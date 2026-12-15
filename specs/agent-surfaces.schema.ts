/**
 * Agent surfaces' schemas (plan `docs/plans/agent-surfaces.md`, Decisions 3 to 6 and 10; values in
 * `agent-surfaces.spec.ts`; acceptance `agent-surfaces.feature.md`). Zod, for main and the runtime
 * only (the chrome imports `agent-surfaces.spec.ts`).
 *
 * - `ShowSurfaceInputSchema` checks the compact tool arguments in both runtime and main.
 *   Main supplies the A2UI components, IDs and child references locally (`surface-check.ts`).
 * - `AgentSurfaceViewSchema`: a resolved surface (`AgentSurfaceView`), as main hands it to the panel
 *   and reads it back from a stored chat: the same safe-text rules, bounded as JSON text
 *   (`maxViewChars`).
 */
import { z } from 'zod';
import { AgentIdSchema } from './agent-protocol.schema';
import { AGENT_SURFACE_LIMITS as L, ISSUE_SEVERITIES, isSuggestionLabel, METRIC_TONES, SURFACE_KEY_PATTERN, type AgentSurfaceView } from './agent-surfaces.spec';
import { isSafeInputText } from './agent-tools.spec';

/** Existing chats can have model-assigned IDs. Keep their original safety rules. */
const RESERVED_SURFACE_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

const surfaceKey = z
  .string()
  .regex(SURFACE_KEY_PATTERN)
  .refine((key) => !RESERVED_SURFACE_KEYS.includes(key), { message: 'a reserved name' });

/** Shown text: 1 to `maxTextChars` characters of safe text, not blank. */
const shownText = z
  .string()
  .min(1)
  .max(L.maxTextChars)
  .refine((text) => isSafeInputText(text, 'text'), { message: 'holds a control or invisible character' })
  .refine((text) => /\S/.test(text), { message: 'blank' });

/** A suggestion's label (`isSuggestionLabel`): what is drawn is what is sent. */
const suggestionLabel = z
  .string()
  .min(1)
  .max(L.maxLabelChars)
  .refine((text) => isSuggestionLabel(text), { message: 'not a suggestion label (safe text, no space at either end, no run of spaces)' });

const issue = z.strictObject({
  severity: z.enum(ISSUE_SEVERITIES),
  title: shownText,
  detail: shownText.optional(),
});
const issueList = z.array(issue).min(1).max(L.maxIssues);

// Each item has its own required fields. Strict objects rule out mixed items and model-supplied
// graph metadata. Keep this schema flat so the model never has to generate IDs or references.
const inputItem = z.union([
  z.strictObject({ label: shownText, value: shownText, caption: shownText.optional(), tone: z.enum(METRIC_TONES).optional() }),
  z.strictObject({ issues: issueList, heading: shownText.optional() }),
  z.strictObject({ suggest: suggestionLabel }),
]);

const fitsChars = (value: unknown, max: number) => JSON.stringify(value).length <= max;

export const ShowSurfaceInputSchema = z
  .strictObject({ items: z.array(inputItem).min(1).max(L.maxComponents - 1) })
  .refine((input) => input.items.filter((item) => 'suggest' in item).length <= L.maxSuggestions, { message: `more than ${L.maxSuggestions} suggestions` })
  .refine((input) => fitsChars(input, L.maxChars), { message: `over ${L.maxChars} characters as JSON` });
export type ShowSurfaceInput = z.output<typeof ShowSurfaceInputSchema>;

// ---- The resolved view --------------------------------------------------------------------------

const issueView = z.strictObject({ severity: z.enum(ISSUE_SEVERITIES), title: shownText, detail: shownText.nullable() });

const itemView = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('metric'), id: surfaceKey, label: shownText, value: shownText, caption: shownText.nullable(), tone: z.enum(METRIC_TONES) }),
  z.strictObject({ kind: z.literal('issues'), id: surfaceKey, heading: shownText.nullable(), issues: z.array(issueView).min(1).max(L.maxIssues) }),
  z.strictObject({ kind: z.literal('suggestion'), id: surfaceKey, label: suggestionLabel }),
]);

/**
 * A resolved surface (`AgentSurfaceView`): what main hands the panel and stores with the chat. At
 * least one item and at most `maxComponents - 1`, each id once, at most `maxSuggestions`
 * suggestions, and at most `maxViewChars` as JSON text.
 */
export const AgentSurfaceViewSchema: z.ZodType<AgentSurfaceView> = z
  .strictObject({
    surfaceId: AgentIdSchema,
    items: z
      .array(itemView)
      .min(1)
      .max(L.maxComponents - 1),
  })
  .refine((view) => new Set(view.items.map((item) => item.id)).size === view.items.length, { message: 'an id used twice' })
  .refine((view) => view.items.filter((item) => item.kind === 'suggestion').length <= L.maxSuggestions, { message: `more than ${L.maxSuggestions} suggestions` })
  .refine((view) => fitsChars(view, L.maxViewChars), { message: `over ${L.maxViewChars} characters as JSON` });
