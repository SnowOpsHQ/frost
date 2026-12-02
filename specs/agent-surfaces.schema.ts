/**
 * Agent surfaces' schemas (plan `docs/plans/agent-surfaces.md`, Decisions 3 to 6 and 10; values in
 * `agent-surfaces.spec.ts`; acceptance `agent-surfaces.feature.md`). Zod, for main and the runtime
 * only (the chrome imports `agent-surfaces.spec.ts`).
 *
 * - `ShowSurfaceInputSchema`: the `show_surface` tool's input. Strict and flat (no recursion, so its
 *   JSON Schema has no `$ref`): a list of components from frost's catalog and a data model. The AI
 *   SDK checks it in the runtime and main parses every `tool.invoke` with it again. It bounds every
 *   field, and the whole input as JSON text (`maxChars`); the shape rules of Decision 3 and the
 *   bindings are main's check (`surface-check.ts`).
 * - `AgentSurfaceViewSchema`: a resolved surface (`AgentSurfaceView`), as main hands it to the panel
 *   and reads it back from a stored chat: the same safe-text rules, bounded as JSON text
 *   (`maxViewChars`).
 */
import { z } from 'zod';
import { AgentIdSchema } from './agent-protocol.schema';
import { AGENT_SURFACE_LIMITS as L, ISSUE_SEVERITIES, isSuggestionLabel, METRIC_TONES, SURFACE_KEY_PATTERN, type AgentSurfaceView } from './agent-surfaces.spec';
import { isSafeInputText } from './agent-tools.spec';

/** Keys no id, data key or path may name (the protocol's own JSON check refuses them in any tool input too). */
export const RESERVED_SURFACE_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

const isSurfaceKey = (key: string) => SURFACE_KEY_PATTERN.test(key) && !RESERVED_SURFACE_KEYS.includes(key);

/** A component id or a data key (`SURFACE_KEY_PATTERN`, never a reserved name). */
const surfaceKey = z
  .string()
  .regex(SURFACE_KEY_PATTERN)
  .refine((key) => !RESERVED_SURFACE_KEYS.includes(key), { message: 'a reserved name' });

/** Whether `text` may be shown: safe text with at least one character that is not a space. */
export function isShownText(text: unknown): text is string {
  return typeof text === 'string' && text.length >= 1 && text.length <= L.maxTextChars && isSafeInputText(text, 'text') && /\S/.test(text);
}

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

/** A binding: `/` and one data key. */
const binding = z
  .strictObject({
    '@path': z
      .string()
      .regex(new RegExp(`^/${SURFACE_KEY_PATTERN.source.slice(1)}`))
      .refine((path) => isSurfaceKey(path.slice(1)), { message: 'a reserved name' })
      .describe('"/" and one top-level key of data, e.g. "/score".'),
  })
  .describe('A value read from data.');

const dynamicText = z.union([shownText, binding]);

const issue = z.strictObject({
  severity: z.enum(ISSUE_SEVERITIES),
  title: shownText,
  detail: shownText.optional(),
});
const issueList = z.array(issue).min(1).max(L.maxIssues);

const id = surfaceKey.describe('The component\'s id; the root\'s is "root".');

const column = z.strictObject({
  id,
  component: z.literal('Column'),
  children: z
    .array(surfaceKey)
    .min(1)
    .max(L.maxComponents - 1)
    .describe('The ids of every other component, in order, each once.'),
});

const metricTile = z.strictObject({
  id,
  component: z.literal('MetricTile'),
  label: dynamicText.describe("What the number measures, e.g. 'Health score'."),
  value: dynamicText.describe("The number as shown, e.g. '72'."),
  caption: dynamicText.optional().describe("Context under the number, e.g. 'out of 100'."),
  tone: z.enum(METRIC_TONES).optional().describe('The band the number falls in (neutral when left out).'),
});

const issueListComponent = z.strictObject({
  id,
  component: z.literal('IssueList'),
  heading: dynamicText.optional().describe("A short heading, e.g. 'Fix first'."),
  issues: z.union([issueList, binding]).describe('The issues, most severe first, or a binding to such a list in data.'),
});

const suggestion = z.strictObject({
  id,
  component: z.literal('Suggestion'),
  label: suggestionLabel.describe("The user's next message, exactly as shown and sent; never a binding."),
});

/** A data value: text (empty allowed here; a binding to it is refused), a finite number, or a list of issues. */
const dataValue = z.union([z.string().max(L.maxTextChars).refine((text) => isSafeInputText(text, 'text'), { message: 'holds a control or invisible character' }), z.number(), issueList]);

/**
 * The data model: a record of data keys. Zod's record skips an own `__proto__` key without a word,
 * so a reserved own key is refused before the record reads the value (the JSON Schema is the
 * record's).
 */
const dataModel = z.preprocess((value, context) => {
  if (typeof value === 'object' && value !== null && RESERVED_SURFACE_KEYS.some((key) => Object.hasOwn(value, key))) context.addIssue({ code: 'custom', message: 'a reserved name' });
  return value;
}, z.record(surfaceKey, dataValue));

/** The whole input as JSON text is at most `maxChars`. */
const fitsChars = (value: unknown, max: number) => JSON.stringify(value).length <= max;

/**
 * The `show_surface` input: components (the root `Column` and its children) and the data their
 * bindings read. Strict at every level: an unknown component or property, a `@call` and any value
 * over its bound are refused, never cut.
 */
export const ShowSurfaceInputSchema = z
  .strictObject({
    components: z
      .array(z.union([column, metricTile, issueListComponent, suggestion]))
      .min(2)
      .max(L.maxComponents)
      .describe('Every component of the card: one Column with the id "root", and the components it lists as its children.'),
    data: dataModel
      .optional()
      .describe('Values the components bind to with {"@path": "/key"}: text, numbers, or lists of issues.'),
  })
  .refine((input) => input.components.filter((item) => item.component === 'Suggestion').length <= L.maxSuggestions, { message: `more than ${L.maxSuggestions} suggestions` })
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
