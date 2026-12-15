// Acceptance: specs/feedback.feature.md (feedback-review-before-open).
import { expect, test } from 'vitest';
import { FEEDBACK_LIMITS } from '@app/specs/feedback.spec';
import { feedbackBody, feedbackTitle } from '../feedback';

test('feedback-review-before-open keeps only the chosen details and proposes a bounded title', () => {
  const message = '  The palette hides\nwhen switching tabs.  ';
  expect(feedbackTitle('bug', message)).toBe('[Bug] The palette hides');
  const title = feedbackTitle('feature', '🔎'.repeat(200));
  expect(title.length).toBeLessThanOrEqual(FEEDBACK_LIMITS.title);
  expect(title).not.toMatch(/[\ud800-\udfff]/u);
  expect(feedbackBody('general', message, ' ', null)).toBe(message.trim());
  expect(feedbackBody('feature', message, '  My workflow ', null)).toBe(message.trim() + '\n\n### Use case\n\nMy workflow');
  expect(feedbackBody('bug', message, 'Steps', 'Frost 1.0.0 · Linux · x64'))
    .toBe(message.trim() + '\n\n### Steps to reproduce\n\nSteps\n\n### App details\n\nFrost 1.0.0 · Linux · x64');
});
