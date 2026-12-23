import type { PermissionPrompt } from '@app/specs/browser.spec';
import type { FloatingPrompt } from '@app/specs/floating-view.schema';
import { PERMISSION_ANSWER_NOTES, PERMISSION_PROMPT_ACTIONS, PERMISSION_PROMPT_EMBEDDED_IN, type PermissionDecision, type PromptKind } from '@app/specs/permissions.spec';

// A request's copy (spec `permissions.feature.md`, The card): "<host> wants to <action>", or
// "<host> (embedded in <top-level host>) wants to <action>", and what each answer lasts.

export interface PromptView {
  /** Which icon and sentence: the permission, with `media` named by its devices. */
  readonly kind: PromptKind;
  /** The requesting origin's host, with its port (the origin as given if it does not parse). */
  readonly host: string;
  /** The full requesting origin (the tooltip). */
  readonly origin: string;
  /** For an embedded requester: the top-level page's host (and full origin); else `null`. */
  readonly embedderHost: string | null;
  readonly embedderOrigin: string | null;
  readonly action: string;
  /** The whole request: the chrome's announcement and the card's description. */
  readonly sentence: string;
}

function kindOf(prompt: Pick<PermissionPrompt, 'permission' | 'mediaTypes'>): PromptKind {
  if (prompt.permission !== 'media') return prompt.permission;
  const types = prompt.mediaTypes ?? [];
  const camera = types.includes('video');
  const microphone = types.includes('audio');
  if (camera && !microphone) return 'camera';
  if (microphone && !camera) return 'microphone';
  return 'camera-microphone';
}

function hostOf(origin: string): string {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

export function promptView(prompt: PermissionPrompt): PromptView {
  const kind = kindOf(prompt);
  const embedder = prompt.topLevelOrigin;
  const host = hostOf(prompt.origin);
  const embedderHost = embedder === null ? null : hostOf(embedder);
  const action = PERMISSION_PROMPT_ACTIONS[kind];
  return {
    kind,
    host,
    origin: prompt.origin,
    embedderHost,
    embedderOrigin: embedder,
    action,
    sentence: `${host}${embedderHost === null ? '' : ` (${PERMISSION_PROMPT_EMBEDDED_IN} ${embedderHost})`} wants to ${action}`,
  };
}

/** What each answer does and for how long, for this request. */
export function answerNotes(prompt: Pick<FloatingPrompt, 'blockLasts' | 'mayAskAgain'>): Record<PermissionDecision, string> {
  return {
    allow: PERMISSION_ANSWER_NOTES.allow,
    block: PERMISSION_ANSWER_NOTES.block[prompt.blockLasts],
    dismiss: PERMISSION_ANSWER_NOTES.dismiss[prompt.mayAskAgain ? 'again' : 'last'],
  };
}
