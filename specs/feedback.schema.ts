import { z } from 'zod';
import { FEEDBACK_IMAGE_CHARS, FEEDBACK_LIMITS, FEEDBACK_PNG, FEEDBACK_RESULTS } from './feedback.spec';

// Main and IPC only. Text and a bounded PNG are the only payloads, never a target URL or file path.
const body = z.string().max(FEEDBACK_LIMITS.body).trim().min(1).regex(/^[^\0]*$/);
const title = z.string().max(FEEDBACK_LIMITS.title).trim().min(1).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
const image = z.string().max(FEEDBACK_IMAGE_CHARS).startsWith(FEEDBACK_PNG).min(FEEDBACK_PNG.length + 1);
export const FeedbackInputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('open'), title, body, image: image.optional() }),
  z.strictObject({ action: z.literal('copy-body'), body }),
  z.strictObject({ action: z.literal('copy-image'), image }),
]);
export type FeedbackInput = z.infer<typeof FeedbackInputSchema>;
export const FeedbackResultSchema = z.enum(FEEDBACK_RESULTS);
export const FeedbackInfoInputSchema = z.undefined();
export const FeedbackInfoSchema = z.string().min(1).max(120).regex(/^Frost [\w.+-]+ · [\w -]+ · [\w-]+$/).nullable();
