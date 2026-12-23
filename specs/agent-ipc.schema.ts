/**
 * The `agent.*` procedures' inputs (Phase 5 Task 6a; acceptance `agent-session.feature.md`,
 * Router). Zod, for `packages/ipc-contract/src/agent-router.ts`; every object is strict and every
 * string bounded. The answers' types are in `agent-session.spec.ts` (no Zod).
 *
 * `agent.setKey`'s `key` is the only secret that crosses IPC, and only renderer → main: no answer,
 * error or state carries a key back (main's store answers `hasKey` only).
 */
import { z } from 'zod';
import { APPROVAL_DECISIONS, MAX_GRANT_ORIGIN_CHARS } from './agent-approvals.spec';
import { AGENT_SKILL_SAVE_MODES, CHAT_EXPORT_FORMATS, CHAT_LIST_FILTERS, CHAT_RETENTIONS, CHAT_SEARCH_MAX_CHARS, chatTitleFromUser, MAX_USER_SKILLS, STORED_CHAT_TITLE_MAX_CHARS } from './agent-data.spec';
import { CREDENTIAL_LIMITS, CREDENTIAL_SLOTS, isValidModelSettings } from './agent-proxy.spec';
import { REASONING_EFFORTS } from './agent-reasoning.spec';
import { ATTACHMENT_ORIGIN_MAX_CHARS, CHAT_TEXT_MAX_CHARS } from './agent-session.spec';
import { ATTACHED_TAB_REFS, isAgentModelId, MODEL_ROUTES, type AgentModelId } from './agent-tools.spec';
import { SKILL_ID_PATTERN, SKILL_LIMITS, SKILL_SLOT_MAX_CHARS } from './skills.spec';
import { PageRefSchema } from './page-ref.schema';

/** A chat id: main makes them with `crypto.randomUUID`. */
export const AgentChatIdSchema = z.uuid();

/** An approval id (main's `crypto.randomUUID`; bounded printable ASCII, so a test broker's ids fit too). */
export const AgentApprovalIdSchema = z.string().min(1).max(128).regex(/^[\x21-\x7e]+$/);

export const AgentWatchInputSchema = z.strictObject({ sinceVersion: z.int().nonnegative() });

/** A message: `chatId` `null` starts a new chat. Not only whitespace. */
export const AgentSendTextInputSchema = z.strictObject({
  chatId: AgentChatIdSchema.nullable(),
  text: z
    .string()
    .min(1)
    .max(CHAT_TEXT_MAX_CHARS)
    .refine((text) => text.trim() !== '', { message: 'empty message' }),
});

/**
 * A skill input the user typed: bounded only. Its text is never shown as an approval and never runs:
 * main cleans it (NFKC, control and invisible characters such as an emoji's joiner or a soft hyphen
 * removed, one line) and quotes it as data (`renderSkill`), so a note with an emoji sequence is
 * accepted rather than refused (Task 7 review).
 */
const skillValue = (max: number) => z.string().max(max);

/**
 * A skill run (Task 7; `AgentSkillRequest`): the skill's id and the inputs the user filled, never
 * text beside them. Main resolves the id (`unknown-skill` if it has none) and refuses an input the
 * skill doesn't declare (`invalid`). `page`: the page of the chat's tab as the user saw it
 * (`page-ref.spec.ts`; `null`: that tab is closed), only compared (`page-changed`).
 */
export const AgentSendSkillInputSchema = z.strictObject({
  chatId: AgentChatIdSchema.nullable(),
  page: PageRefSchema.nullable(),
  skillId: z.string().min(SKILL_LIMITS.minIdChars).max(SKILL_LIMITS.maxIdChars).regex(SKILL_ID_PATTERN),
  userNote: skillValue(SKILL_SLOT_MAX_CHARS.userNote).optional(),
  targetQuery: skillValue(SKILL_SLOT_MAX_CHARS.targetQuery).optional(),
});

/** `agent.send`: a typed message or a skill run. */
export const AgentSendInputSchema = z.union([AgentSendTextInputSchema, AgentSendSkillInputSchema]);

export const AgentChatInputSchema = z.strictObject({ chatId: AgentChatIdSchema });

export const AgentAnswerApprovalInputSchema = z.strictObject({ approvalId: AgentApprovalIdSchema, decision: z.enum(APPROVAL_DECISIONS) });

/**
 * A route and model: a catalogue id, or a `chatgpt/<slug>` on the `chatgpt` route (bounded and
 * well-formed here; main also requires the slug to be in the account's last model list).
 */
export const AgentSetModelInputSchema = z
  .strictObject({ route: z.enum(MODEL_ROUTES), modelId: z.custom<AgentModelId>((value) => typeof value === 'string' && value.length <= 128 && isAgentModelId(value)) })
  .refine((value) => isValidModelSettings(value), { message: 'the route does not serve this model' });

/**
 * `agent.setReasoningEffort` (Phase 8 Task 8b, Decision 8): the level to store beside the route and
 * model, one of `REASONING_EFFORTS` and nothing else (never a provider's wire value). Any level is
 * stored; one the selected model doesn't offer acts as `auto` (`effectiveEffort`).
 */
export const AgentSetReasoningEffortInputSchema = z.strictObject({ effort: z.enum(REASONING_EFFORTS) });

/**
 * A key to store. Bounded loosely (whitespace around a pasted key is trimmed by main's store,
 * `normalizeKey`, which refuses anything that isn't a key with `invalid`). Zod's issues can quote
 * parts of an input (an unrecognized key's name), so the IPC's error formatter replaces every
 * refused input's message with its code (`BAD_REQUEST`): no error carries a key back.
 */
export const AgentSetKeyInputSchema = z.strictObject({ slot: z.enum(CREDENTIAL_SLOTS), key: z.string().min(1).max(CREDENTIAL_LIMITS.maxKeyChars * 2) });

export const AgentClearKeyInputSchema = z.strictObject({ slot: z.enum(CREDENTIAL_SLOTS) });

// ---- ChatGPT plan (`agent-chatgpt.spec.ts`; plan `docs/plans/agent-chatgpt-plan.md`) ---------

/**
 * `agent.chatgptSignIn`: start a sign-in (main spends the sender window's live user gesture, then
 * opens the system browser). `reconsent` asks the browser to show the consent screen again
 * (`prompt=consent`), to turn plan usage on after it was declined. `differentAccount` ("Use a
 * different account"; v1 keeps one account) first signs the current account out (revoking its
 * tokens) and forgets frost's registration, so the sign-in registers fresh and may come back as
 * another account. `agent.chatgptCancel`, `agent.chatgptSignOut` and `agent.chatgptAcknowledge`
 * take no input (`AgentChatgptNoInputSchema`, or none, as `agent.newChat`).
 */
export const AgentChatgptSignInInputSchema = z.strictObject({ reconsent: z.boolean().optional(), differentAccount: z.boolean().optional() });
export const AgentChatgptNoInputSchema = z.strictObject({});

// ---- Task 9: grants page, chat data, skills editor (`agent-data.spec.ts`) --------------------

/** A grant to revoke: a tool name and an origin, bounded (main revokes only what `canGrant` allows). */
export const AgentRevokeGrantInputSchema = z.strictObject({
  tool: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  origin: z.string().min(1).max(MAX_GRANT_ORIGIN_CHARS),
});

export const AgentSetReadToolsAllowedInputSchema = z.strictObject({ allowed: z.boolean() });

export const AgentSetChatRetentionInputSchema = z.strictObject({ retention: z.enum(CHAT_RETENTIONS) });

export const AgentExportChatInputSchema = z.strictObject({ chatId: AgentChatIdSchema, format: z.enum(CHAT_EXPORT_FORMATS) });

/** A skill id to look up, delete or duplicate (well-formed; main resolves it). */
export const AgentSkillIdInputSchema = z.strictObject({ id: z.string().min(SKILL_LIMITS.minIdChars).max(SKILL_LIMITS.maxIdChars).regex(SKILL_ID_PATTERN) });

/** `agent.setSkillEnabled` (Phase 8 Task 5): a well-formed skill id and the switch's new position; main resolves the id. */
export const AgentSetSkillEnabledInputSchema = z.strictObject({
  id: z.string().min(SKILL_LIMITS.minIdChars).max(SKILL_LIMITS.maxIdChars).regex(SKILL_ID_PATTERN),
  enabled: z.boolean(),
});

/**
 * A skill draft from the editor (`AgentSkillDraft`): only its shape is bounded here, loosely, so a
 * mistake comes back from main as inline errors (`agent.saveSkill` validates it with `SkillSchema`)
 * rather than a refused call. Strings are bounded a little past the schema's caps.
 */
const draftText = (max: number) => z.string().max(max * 2);
export const AgentSkillDraftSchema = z.strictObject({
  id: draftText(SKILL_LIMITS.maxIdChars),
  name: draftText(SKILL_LIMITS.maxNameChars),
  description: draftText(SKILL_LIMITS.maxDescriptionChars),
  allowedTools: z.array(z.string().max(64)).max(32),
  instructions: draftText(SKILL_LIMITS.maxInstructionChars),
  inputs: z
    .array(
      z.strictObject({
        slot: z.string().max(32),
        label: draftText(SKILL_LIMITS.maxInputLabelChars),
        placeholder: draftText(SKILL_LIMITS.maxInputPlaceholderChars).optional(),
      }),
    )
    .max(8),
});

export const AgentSaveSkillInputSchema = z.strictObject({ skill: AgentSkillDraftSchema, mode: z.enum(AGENT_SKILL_SAVE_MODES) });

// ---- Phase 8 Task 6: skill files (`agent-data.spec.ts`, Skill files) --------------------------
// The renderer never names a file: main asks in its own save and open dialogs. `agent.previewSkillImport`
// takes no input.

const skillIdInput = z.string().min(SKILL_LIMITS.minIdChars).max(SKILL_LIMITS.maxIdChars).regex(SKILL_ID_PATTERN);

/** `agent.exportSkills`: the user's skills to export (well-formed ids, each once), or `'all-mine'`. */
export const AgentExportSkillsInputSchema = z.strictObject({
  ids: z.union([
    z.literal('all-mine'),
    z
      .array(skillIdInput)
      .min(1)
      .max(MAX_USER_SKILLS)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'an id is listed twice' }),
  ]),
});

/** An import review's token (main's `crypto.randomUUID`). */
export const AgentSkillImportTokenSchema = z.uuid();

/** `agent.importSkills`: the review's token and the entries to import (their indices in the file, each once). */
export const AgentImportSkillsInputSchema = z.strictObject({
  token: AgentSkillImportTokenSchema,
  indices: z
    .array(
      z
        .int()
        .min(0)
        .max(MAX_USER_SKILLS - 1),
    )
    .min(1)
    .max(MAX_USER_SKILLS)
    .refine((indices) => new Set(indices).size === indices.length, { message: 'an entry is listed twice' }),
});

/** `agent.cancelSkillImport`: drops the review's token (nothing is imported). */
export const AgentCancelSkillImportInputSchema = z.strictObject({ token: AgentSkillImportTokenSchema });

// ---- Phase 11 Task 8: chat history (`agent-data.spec.ts`, Chat history) -----------------------

/**
 * `agent.listChats`: the `active` or `archived` chats, and with a non-blank `query` (at most
 * `CHAT_SEARCH_MAX_CHARS`) only those whose title or text holds it, each with its `match`.
 */
export const AgentListChatsInputSchema = z.strictObject({
  filter: z.enum(CHAT_LIST_FILTERS),
  query: z.string().max(CHAT_SEARCH_MAX_CHARS).optional(),
});

/** `agent.renameChat`: one line, 1 to `STORED_CHAT_TITLE_MAX_CHARS` characters once trimmed (`chatTitleFromUser`; main cleans it again). */
export const AgentRenameChatInputSchema = z.strictObject({
  chatId: AgentChatIdSchema,
  title: z
    .string()
    .min(1)
    .max(STORED_CHAT_TITLE_MAX_CHARS)
    .refine((title) => chatTitleFromUser(title) !== null, { message: 'not a title' }),
});

/** `agent.archiveChat`: archive (`true`) or bring back to the active list (`false`). */
export const AgentArchiveChatInputSchema = z.strictObject({ chatId: AgentChatIdSchema, archived: z.boolean() });

/** A message id in a chat's state (`AgentMessageView.id`; main's own, bounded printable ASCII). */
export const AgentMessageIdSchema = z.string().min(1).max(128).regex(/^[\x21-\x7e]+$/);

/**
 * `agent.copyMessage` (plan `docs/plans/agent-ai-elements.md`, Decision 5): main writes the text of
 * assistant message `messageId` in chat `chatId`, as it holds it, to the system clipboard. The chrome
 * names the message, never the text, and has no clipboard access of its own.
 */
export const AgentCopyMessageInputSchema = z.strictObject({ chatId: AgentChatIdSchema, messageId: AgentMessageIdSchema });

// ---- Phase 11 Task 9: @-attached tabs (`agent-attach.feature.md`, Decision 11) ----------------
// The user attaches and detaches tabs from the chrome only; the model can never attach one. `chatId`
// `null` is the new chat the next message starts (its attachments move to that chat). Answers are
// in `agent-session.spec.ts` (`AgentAttachableTab`, `AGENT_ATTACH_RESULTS`).

/** `agent.attachableTabs`: the open web tabs the user may attach to the chat (or the new chat). */
export const AgentAttachableTabsInputSchema = z.strictObject({ chatId: AgentChatIdSchema.nullable() });

/**
 * `agent.attachTab`: attach tab `tabId` (main's tab id) as the menu showed it, on `origin`: main
 * refuses (`not-attachable`) unless it is an open web tab whose page is still on that origin.
 */
export const AgentAttachTabInputSchema = z.strictObject({ chatId: AgentChatIdSchema.nullable(), tabId: z.int().positive(), origin: z.string().min(1).max(ATTACHMENT_ORIGIN_MAX_CHARS) });

/** `agent.detachTab`: detach the chat's attachment `ref`. */
export const AgentDetachTabInputSchema = z.strictObject({ chatId: AgentChatIdSchema.nullable(), ref: z.enum(ATTACHED_TAB_REFS) });
