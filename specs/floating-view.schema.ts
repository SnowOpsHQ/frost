/**
 * The floating view's IPC (acceptance `floating-view.feature.md`): what `floating.watch` answers and the inputs
 * of the `floating.*` procedures. Main-only (Zod): the view's page imports this module's types only. Every input
 * is strict, so an unknown key, an over-long text or a malformed id is refused before anything is called.
 */
import { z } from 'zod';
import { FindCloseInputSchema, FindSearchInputSchema, FindStateSchema, FindStepInputSchema } from './browser-polish.schema';
import { FIND_LIST_MAX, FIND_SENTENCE_LIMITS } from './browser-polish.spec';
import { PermissionPromptSchema } from './browser.spec';
import { FLOATING_ENTRIES, FLOATING_LEAVES, FLOATING_MAX_MEASURED_HEIGHT } from './floating-view.spec';
import { PERMISSION_DECISIONS } from './permissions.spec';

/** The words around one match, cut and cleaned by the reader; untrusted page text, always drawn as text. */
export const FindSentenceSchema = z.strictObject({
  before: z.string().max(2 * FIND_SENTENCE_LIMITS.before + 1),
  match: z.string().max(2 * FIND_SENTENCE_LIMITS.match + 1),
  after: z.string().max(2 * FIND_SENTENCE_LIMITS.after + 1),
});
export type FindSentence = z.infer<typeof FindSentenceSchema>;

/**
 * Whether the words are in the page's title, meta description and headings (all read from this document); `null`: not
 * known (not in the first `FIND_PLACE_MAX_CHARS` of a longer one; of the headings, whenever none was found to have them:
 * a closed shadow root can draw a text in one, and no script can see that).
 */
export const FindPlacesSchema = z.strictObject({ title: z.boolean().nullable(), description: z.boolean().nullable(), headings: z.literal(true).nullable() });
export type FindPlaces = z.infer<typeof FindPlacesSchema>;

/**
 * The visible tab's open Find Bar: its find state, and what was read from the page for the latest answer.
 * `quotes`: `none` (no text, or no match), `pending` (an answer or a reading is still out; `list` may still be the
 * last one), `shown` (`list` agrees with Chromium's answer), `unavailable` (it can't be shown to agree) or `moved`
 * (the page changed its address since). `reading` names the reading `list` came from: `floating.goTo` echoes it.
 * A `null` row is a match in a form field: counted, never quoted. `counted`: `matches` and `active` are Chromium's answer for
 * this page and are shown; not before its first one, nor once the page has moved on, until it is searched again.
 */
export const FloatingFindSchema = FindStateSchema.extend({
  counted: z.boolean(),
  quotes: z.enum(['none', 'pending', 'shown', 'unavailable', 'moved']),
  reading: z.int().nonnegative(),
  list: z.strictObject({ from: z.int().positive(), rows: z.array(FindSentenceSchema.nullable()).min(1).max(FIND_LIST_MAX) }).nullable(),
  places: FindPlacesSchema.nullable(),
});
export type FloatingFind = z.infer<typeof FloatingFindSchema>;

/** The visible tab's request, with what its answers will do (`permissions.feature.md`, What each answer lasts). */
export const FloatingPromptSchema = PermissionPromptSchema.extend({
  /** The asking page, or the page around it, came over plain http. */
  insecure: z.boolean(),
  /** A Block is stored until Clear Browsing Data; in a location tab it is kept for this run only. */
  blockLasts: z.enum(['until-cleared', 'until-quit']),
  /** Whether the site may ask again after "Not now" (not once `MAX_PROMPT_IGNORES` is reached). */
  mayAskAgain: z.boolean(),
});
export type FloatingPrompt = z.infer<typeof FloatingPromptSchema>;

export const FloatingStateSchema = z.strictObject({
  version: z.int().positive(),
  /** What the view is about (tab, request, Find); `''`: nothing. A measured height counts only for the same key. */
  key: z.string().max(128),
  /** Whether main has the view on screen. */
  shown: z.boolean(),
  /** Goes up whenever main moves, covers, shows or raises the view, or its window does; Allow must name it. */
  placement: z.int().nonnegative(),
  /** The last time focus was sent in from the chrome, and at which end. */
  entry: z.strictObject({ seq: z.int().nonnegative(), at: z.enum(FLOATING_ENTRIES) }),
  find: FloatingFindSchema.nullable(),
  prompt: FloatingPromptSchema.nullable(),
});
export type FloatingState = z.infer<typeof FloatingStateSchema>;

/** `floating.measured`: the height the content for `key` needs, in CSS px. Nothing else of the view's place is its to say. */
export const FloatingMeasuredInputSchema = z.strictObject({ key: z.string().min(1).max(128), height: z.number().positive().max(FLOATING_MAX_MEASURED_HEIGHT) });
export const FloatingLeaveInputSchema = z.strictObject({ to: z.enum(FLOATING_LEAVES) });
export const FloatingSearchInputSchema = FindSearchInputSchema;
export const FloatingStepInputSchema = FindStepInputSchema;
export const FloatingCloseFindInputSchema = FindCloseInputSchema;
/** `floating.goTo`: match `ordinal` (counted as Chromium does, from 1) of the list read as `reading`. */
export const FloatingGoToInputSchema = z.strictObject({ tabId: z.int().positive(), reading: z.int().positive(), ordinal: z.int().positive() });
/** `floating.answerPermission`: the request shown, the answer, and where the view stood when it was given. */
export const FloatingAnswerInputSchema = z.strictObject({ promptId: z.uuid(), decision: z.enum(PERMISSION_DECISIONS), placement: z.int().nonnegative() });
export type FloatingAnswerInput = z.infer<typeof FloatingAnswerInputSchema>;
/** `browser.enterFloating` (the chrome's only say): send keyboard focus into the view, at one end. */
export const EnterFloatingInputSchema = z.strictObject({ at: z.enum(FLOATING_ENTRIES) });
