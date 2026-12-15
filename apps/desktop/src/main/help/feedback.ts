import type { FeedbackInput } from '@app/specs/feedback.schema';
import { FEEDBACK_LIMITS, feedbackHandoff, type FeedbackResult } from '@app/specs/feedback.spec';
import { pngSize } from '../screenshots/composite';
import { overlayBytes } from '../screenshots/edit';

interface FeedbackPorts {
  consumeGesture(windowId: number): boolean;
  copyText(body: string): Promise<void>;
  copyImage(png: Buffer): Promise<boolean>;
  open(url: string, gesture: boolean): Promise<boolean>;
}

// feedback.feature.md: one trusted input for one copy or handoff. Never log exceptions
// (browser errors can contain the entire draft). No upload, token or configurable target.
export async function handleFeedback(windowId: number, input: FeedbackInput, ports: FeedbackPorts): Promise<FeedbackResult> {
  if (!ports.consumeGesture(windowId)) return 'needs-gesture';
  const plan = input.action === 'open' ? feedbackHandoff(input.title, input.body) : null;
  try {
    if (input.action === 'copy-body' || (input.action === 'open' && plan?.copyBody)) {
      await ports.copyText(input.body);
    } else if (input.image !== undefined) {
      const png = overlayBytes(input.image, FEEDBACK_LIMITS.imageBytes);
      if (typeof png === 'string') return 'copy-failed';
      const size = pngSize(png);
      if (!size || Math.max(size.width, size.height) > FEEDBACK_LIMITS.imageSide || !(await ports.copyImage(png))) return 'copy-failed';
    }
  } catch {
    return 'copy-failed';
  }
  if (!plan) return 'copied';
  try {
    return (await ports.open(plan.url, true)) ? 'opened' : 'open-failed';
  } catch {
    return 'open-failed';
  }
}
