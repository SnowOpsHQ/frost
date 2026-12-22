import { HELP_URLS } from './help.spec';

// Feedback sheet (feedback.feature.md). Shared by the chrome and main, no Zod.
export const FEEDBACK_LIMITS = {
  message: 5000,
  detail: 2000,
  title: 120,
  body: 7500,
  // Conservative budget for the complete, percent-encoded external URL.
  url: 1900,
  imageBytes: 8 * 1024 * 1024,
  imageSide: 2048,
} as const;
export const FEEDBACK_PNG = 'data:image/png;base64,';
export const FEEDBACK_IMAGE_CHARS = FEEDBACK_PNG.length + 4 * Math.ceil(FEEDBACK_LIMITS.imageBytes / 3);

export const FEEDBACK_TYPES = {
  general: {
    label: 'General', when: 'A thought or a question', prefix: 'Feedback',
    question: 'What’s on your mind?', hint: 'Tell us what’s working well or what could be better.',
    detail: 'Example', addDetail: 'Add example', detailHint: 'Describe a time you noticed this.',
  },
  bug: {
    label: 'Bug report', when: 'Something is broken', prefix: 'Bug',
    question: 'What went wrong?', hint: 'Tell us what happened and what you expected.',
    detail: 'Steps to reproduce', addDetail: 'Add steps', detailHint: 'Walk us through what you did, one step per line.',
  },
  feature: {
    label: 'Feature request', when: 'Something is missing', prefix: 'Feature',
    question: 'What would you like to do?', hint: 'Describe the feature or improvement you’d like to see.',
    detail: 'Use case', addDetail: 'Add use case', detailHint: 'What would this help you do in Frost?',
  },
} as const;
export type FeedbackType = keyof typeof FEEDBACK_TYPES;

export const FEEDBACK_RESULTS = ['opened', 'copied', 'needs-gesture', 'copy-failed', 'open-failed'] as const;
export type FeedbackResult = (typeof FEEDBACK_RESULTS)[number];

/** Exactly what the review describes. Screenshots never enter a URL. */
export function feedbackHandoff(title: string, body: string) {
  const url = new URL(HELP_URLS.issue);
  url.searchParams.set('title', title);
  url.searchParams.set('body', body);
  const copyBody = url.href.length > FEEDBACK_LIMITS.url;
  if (copyBody) url.searchParams.delete('body');
  return { url: url.href, copyBody };
}
