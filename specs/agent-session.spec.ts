/**
 * The agent panel's view of main's chat sessions (Phase 5 Task 6a; acceptance
 * `agent-session.feature.md`). Plain values and types with no Zod, so the chrome renderer imports
 * them as they are (the `agent.*` procedures' inputs are in `agent-ipc.schema.ts`). It imports only
 * the plain, Zod-free `agent-approvals.spec.ts` values.
 *
 * Main keeps the chats (`apps/desktop/src/main/agent/session.ts`) and answers `agent.watch` with an
 * `AgentState`: what the panel shows and nothing more. No key, no part of one and no plaintext
 * secret is ever in it; tool output appears only as bounded, inert preview text.
 */
import { MAX_TOOL_CALLS_PER_TURN, type ApprovalDecision, type ToolActivityStatus } from './agent-approvals.spec';
import type { ChatRetention, ChatSearchMatch } from './agent-data.spec';
import type { ChatgptAccountView, ChatgptFailure, ChatgptModelView } from './agent-chatgpt.spec';
import type { AgentMcpView } from './agent-mcp.spec';
import type { AgentSurfaceView } from './agent-surfaces.spec';
import { MAX_OUTPUT_TOKENS, type KeyProtection } from './agent-proxy.spec';
import type { ReasoningEffort } from './agent-reasoning.spec';
import { isAllowedModelId, type AgentModelId, type AgentToolRisk, type AttachedTabRef, type ModelId, type ModelRoute, type ToolErrorCode } from './agent-tools.spec';
import type { SkillCategory, SkillInputSlot } from './skills.spec';
import { PROBE_AGENT_IDS, PROBE_LIMITS } from './visibility-probes.spec';
import { AI_SEARCH_API_PROVIDER, AI_SEARCH_ENGINE_LABELS, AI_SEARCH_VIA_LABELS, isAiSearchEngine, isAiSearchVia } from './ai-search.spec';
import { DATA_PROVIDER_LABELS } from './data-sources.spec';
import type { PageRef } from './page-ref.spec';

// ---- Bounds ----------------------------------------------------------------------------------

/** The longest message the user may send (characters; the protocol allows more, `maxMessageChars`). */
export const CHAT_TEXT_MAX_CHARS = 32_000;
/** A chat's title: the first line of its first message, cut (characters). */
export const CHAT_TITLE_MAX_CHARS = 80;
/**
 * Chats kept in memory; past it the least recently used idle chat is dropped (Task 9 stores the same
 * most recent chats on disk, `MAX_STORED_CHATS`). A running chat is never dropped.
 */
export const MAX_CHATS_KEPT_IN_MEMORY = 50;
/** Entries (user messages and assistant steps) the panel is sent for the selected chat: the latest. */
export const MAX_DISPLAY_ENTRIES = 200;
/** A tool card's input preview (JSON text, characters; the approval card shows the whole input). */
export const TOOL_CARD_INPUT_PREVIEW_CHARS = 1000;
/** A tool card's output preview (JSON text of the untrusted data, or the error message; characters). */
export const TOOL_CARD_OUTPUT_PREVIEW_CHARS = 2000;
/**
 * Tool cards one turn may show: the broker's `MAX_TOOL_CALLS_PER_TURN`. A turn's `chat.step`s are
 * capped at `MAX_TOOL_STEPS`. Past either, main ignores what the runtime sends and counts a strike.
 */
export const MAX_TOOL_CARDS_PER_TURN = MAX_TOOL_CALLS_PER_TURN;
/**
 * How long a turn may go on after Stop before main ends it itself and restarts the runtime
 * (milliseconds): a runtime that ignores `chat.stop` can't keep every send `busy`.
 */
export const STOP_DEADLINE_MS = 5_000;
/** The chat's error when that happens. */
export const STOP_DEADLINE_MESSAGE = 'The agent did not stop in time, so frost restarted it.';
/** Streaming text is published at most this often (milliseconds), so long-polls aren't flooded. */
export const AGENT_DELTA_COALESCE_MS = 50;
/**
 * How long `agent.watch` waits for a change before answering the current state (milliseconds): the
 * same as `browser.watch`'s `WATCH_TIMEOUT_MS` (`browser.spec.ts`, which needs Zod; a test keeps
 * them equal).
 */
export const AGENT_WATCH_TIMEOUT_MS = 25_000;
/** At most this many `agent.watch` calls wait at once; one more answers the oldest early. */
export const MAX_PENDING_AGENT_WATCHES = 4;
/**
 * After an approval card appears, how long its Allow buttons stay disabled (milliseconds), so a
 * click meant for something else can't approve it (Task 4 review; the panel enforces it).
 */
export const APPROVAL_ENABLE_DELAY_MS = 500;
/** What an `execute_javascript` approval card says beside the code (Task 5 review). */
export const EXECUTE_JS_APPROVAL_NOTE = 'Runs alongside any code you allowed earlier on this page.';
/**
 * What a `run_visibility_probes` approval card says (Task 8, the SERP wiring and its security
 * review): what frost will actually do, plainly. Phase 3's probes fetch the page once per agent it
 * models (its own browser, then search and AI crawlers, each with that crawler's user agent),
 * following redirects, without cookies, ask once for the site's `/llms.txt` (Phase 9, counted in
 * `PROBE_LIMITS.maxRunRequests`), and read the site's robots.txt from main's cache. Its run
 * can't be stopped once started.
 */
export const RUN_PROBES_APPROVAL_NOTE = `frost will fetch this page as search and AI crawlers would: up to ${PROBE_LIMITS.maxRunRequests} requests (${PROBE_AGENT_IDS.length} user agents, its own browser's and each crawler's it models, and one request for the site's /llms.txt, redirects followed), without cookies; robots.txt may come from cache. The site sees these requests. Stop stops waiting; a run already started finishes.`;

/**
 * What a `run_ai_search` approval card says (Phase 12 Task 8, plan Decision 8), in frost's own words:
 * which engine and how it is reached (its label: `chatgpt` is "OpenAI web search — may differ from
 * the ChatGPT app"), that the request goes through the user's own API key and spends their credit,
 * and that the query is sent exactly as shown. `via` is always `api` in this phase (signed-in tabs are
 * the deferred proposal D1). An engine or via main doesn't know (never in an approved input) gets a
 * note that says so rather than guessing.
 */
export function runAiSearchApprovalNote(engine: unknown, via: unknown): string {
  if (!isAiSearchEngine(engine) || !isAiSearchVia(via)) return 'frost would send this query to an AI search engine it does not recognise. Deny it.';
  const provider = AI_SEARCH_API_PROVIDER[engine];
  const through = provider === null ? `its ${AI_SEARCH_VIA_LABELS[via]}` : `the ${DATA_PROVIDER_LABELS[provider]} ${AI_SEARCH_VIA_LABELS[via]}`;
  return `frost will send the query exactly as shown to ${AI_SEARCH_ENGINE_LABELS[engine]}, through ${through} with your own API key, and the provider bills your account for it. The answer comes back as untrusted data.`;
}

/**
 * Each allowed model's context window (tokens), for the context meter; `null` where frost has no
 * published figure to rely on (the meter then shows tokens without a percentage). The Anthropic
 * figures are the provider's documented ones; the OpenAI ones are left `null` because the installed
 * provider package publishes none, and frost doesn't guess. The Gemini and Grok figures are the
 * gateway's published `context_window` for each id (its public model list, 2026-10-30; Phase 8
 * Task 7, Open question 2).
 */
export const MODEL_CONTEXT_WINDOWS: Readonly<Record<ModelId, number | null>> = {
  'anthropic/claude-sonnet-5-5': 1_000_000,
  'anthropic/claude-opus-5-5': 1_000_000,
  'openai/gpt-5': null,
  'openai/gpt-5-mini': null,
  'google/gemini-4-argon': 1_000_000,
  'google/gemini-3.8-flash': 1_000_000,
  'spacexai/grok-4.7': 500_000,
  'spacexai/grok-4.20-non-reasoning': 2_000_000,
};

/** A model's context window: the catalogue's figure, `null` for a ChatGPT model (no published figure frost relies on). */
export function modelContextWindow(modelId: AgentModelId): number | null {
  return isAllowedModelId(modelId) ? MODEL_CONTEXT_WINDOWS[modelId] : null;
}

// ---- The history a turn sends (whole-branch review) ---------------------------------------------

/**
 * Characters per token assumed when fitting a chat's history to a model's context window. Low on
 * purpose: JSON tool output and text in many languages run at about three characters per token or
 * fewer, and overestimating the room is what makes every later turn fail.
 */
export const HISTORY_CHARS_PER_TOKEN = 3;
/** Tokens kept free beside the history (besides `MAX_OUTPUT_TOKENS`): the system prompt and the tools' definitions. */
export const HISTORY_HEADROOM_TOKENS = 24_000;
/** The context window assumed for a model with no published figure (`MODEL_CONTEXT_WINDOWS` `null`). */
export const DEFAULT_CONTEXT_WINDOW_TOKENS = 128_000;
/**
 * The most of a chat's history main keeps in memory and sends, as the JSON text of its messages
 * (characters): past it the oldest tool outputs are shortened first, then the oldest exchanges go.
 */
export const CHAT_HISTORY_MAX_CHARS = 1_000_000;
/** The most of a chat's display entries kept in memory (their text and card previews, characters). */
export const CHAT_ENTRIES_MAX_CHARS = 500_000;
/** The least a turn's history may be given, whatever the model (characters): a long message fits. */
export const HISTORY_MIN_BUDGET_CHARS = 80_000;
/** What a shortened tool result says instead of its data (still wrapped untrusted, still paired with its call). */
export const OMITTED_TOOL_OUTPUT = '[older tool output omitted]';

/**
 * The characters of history a turn on `modelId` may send: its context window (or
 * `DEFAULT_CONTEXT_WINDOW_TOKENS`) less the output cap and `HISTORY_HEADROOM_TOKENS`, at
 * `HISTORY_CHARS_PER_TOKEN`, less `reservedChars` (what else the request carries: the system
 * prompt, MCP tool definitions), within `HISTORY_MIN_BUDGET_CHARS`–`CHAT_HISTORY_MAX_CHARS`.
 */
export function historyBudgetChars(modelId: AgentModelId, reservedChars = 0): number {
  const window = modelContextWindow(modelId) ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
  const chars = (window - MAX_OUTPUT_TOKENS - HISTORY_HEADROOM_TOKENS) * HISTORY_CHARS_PER_TOKEN - Math.max(0, reservedChars);
  return Math.min(CHAT_HISTORY_MAX_CHARS, Math.max(HISTORY_MIN_BUDGET_CHARS, Math.floor(chars)));
}

// ---- The e2e seam ----------------------------------------------------------------------------

/**
 * The e2e seam's switch (unpackaged builds only; a packaged build refuses to start with it,
 * `PACKAGED_FORBIDDEN_SWITCHES`): `--frost-e2e-agent-script=<file>` names a JSON script
 * (`AgentE2eScriptSchema`, `agent-e2e-script.schema.ts`) that the runtime plays as its model instead
 * of a provider, with no model request at all. With it, a turn needs no stored key.
 */
export const AGENT_E2E_SCRIPT_SWITCH = 'frost-e2e-agent-script' as const;
/** The runtime's environment variable carrying the script (its canonical JSON text). */
export const AGENT_E2E_SCRIPT_ENV = 'FROST_E2E_AGENT_SCRIPT' as const;
/** The longest script (canonical JSON text, characters; also bounds the file read). */
export const AGENT_E2E_SCRIPT_MAX_CHARS = 64_000;

// ---- Answers ---------------------------------------------------------------------------------

/**
 * `agent.send`'s answer:
 * - `started`: the turn is running (its progress shows in `agent.watch`);
 * - `busy`: a turn is already running (one at a time, app-wide; nothing queued);
 * - `setup-needed`: the selected route has no usable key;
 * - `not-entitled`: unreachable in this build: the agent is never gated (`UNGATED_FEATURES` in
 *   `entitlements-snapshot.spec.ts`; main's entitlements port always allows). Kept for wire
 *   compatibility and the port's test seam;
 * - `no-tab`: no tab to work on;
 * - `unknown-chat`: no such chat;
 * - `invalid`: empty text, or a skill input the skill doesn't declare;
 * - `unavailable`: the agent process couldn't be started, or refused the turn;
 * - `unknown-skill`: no such skill (Task 7).
 */
export const AGENT_SEND_RESULTS = ['started', 'busy', 'setup-needed', 'not-entitled', 'no-tab', 'unknown-chat', 'invalid', 'unavailable', 'unknown-skill', 'page-changed'] as const;
export type AgentSendResult = (typeof AGENT_SEND_RESULTS)[number];

/** `agent.setKey`'s answer (main's key store's; never the key). */
export const AGENT_SET_KEY_RESULTS = ['stored', 'invalid', 'no-keychain', 'failed'] as const;
export type AgentSetKeyResult = (typeof AGENT_SET_KEY_RESULTS)[number];

/**
 * `agent.answerApproval`'s answer: `answered` (allowed once or denied), `granted` (allowed, and a
 * standing grant stored), `unknown` (no such pending request: answered, expired, never existed),
 * `not-grantable` (Allow for this site where it can't be granted; still pending), `invalid`.
 */
export const AGENT_ANSWER_RESULTS = ['answered', 'granted', 'unknown', 'not-grantable', 'invalid'] as const;
export type AgentAnswerResult = (typeof AGENT_ANSWER_RESULTS)[number];

// ---- The state -------------------------------------------------------------------------------

/** The agent process, as the host reports it. */
export type AgentRuntimeStatus = 'stopped' | 'starting' | 'ready' | 'crashed';
export type AgentRuntimeFailure = 'exited' | 'ready-timeout' | 'protocol-mismatch' | 'fork-failed' | 'misbehaved' | 'unresponsive';

/** What the agent process's isolation is, said plainly (plan decision 6); never claims more. */
export interface AgentIsolationView {
  /** Whether the running (or last) runtime reported its network globals removed. */
  readonly networkGlobalsRemoved: boolean;
  /** Whether a file sandbox is in effect (Node's permission model): `false` on Electron 45. */
  readonly fileSandbox: boolean;
  /** One plain sentence for the settings page. */
  readonly note: string;
}

/**
 * The ChatGPT plan route's setup (`agent-chatgpt.spec.ts`): the account's view (never a token, a
 * client id or a host id) and the models its last list offered, in the server's order.
 */
export interface AgentChatgptView {
  readonly account: ChatgptAccountView;
  readonly models: readonly ChatgptModelView[];
}

/**
 * The reasoning setting as the panel shows it (Phase 8 Task 8b, Decision 8): the level in effect for
 * the selected model (`effectiveEffort`: a stored level the model doesn't offer reads `auto`), which
 * is the one the next turn sends, and the levels the model offers (`reasoningLevels`, `auto` first;
 * on the `chatgpt` route `auto` plus what the account's list advertises for it).
 */
export interface AgentReasoningView {
  readonly effort: ReasoningEffort;
  readonly levels: readonly ReasoningEffort[];
}

export interface AgentSetupView {
  readonly route: ModelRoute;
  /** A catalogue id, a CLI default id, or a `chatgpt/<slug>` on the `chatgpt` route. */
  readonly modelId: AgentModelId;
  /** The models the selected route serves (on `chatgpt`, the account's listed models). */
  readonly allowedModels: readonly AgentModelId[];
  /** Whether each slot holds a usable key (never the key). */
  readonly keys: { readonly anthropic: boolean; readonly openai: boolean; readonly gateway: boolean };
  /** The ChatGPT sign-in and its models. */
  readonly chatgpt: AgentChatgptView;
  /** The reasoning level in effect for the selected model, and the levels it offers. */
  readonly reasoning: AgentReasoningView;
  /**
   * Whether a turn can start: the route's key is set, or on `chatgpt` signed in with plan usage on
   * and the model in the account's last list, or the selected CLI executable was found (or the e2e
   * seam is on). Only the CLI itself knows whether its account can answer.
   */
  readonly ready: boolean;
  readonly protection: KeyProtection;
  readonly runtime: { readonly status: AgentRuntimeStatus; readonly lastFailure: AgentRuntimeFailure | null };
  readonly isolation: AgentIsolationView;
}

export interface AgentChatSummary {
  readonly id: string;
  readonly title: string;
  /** The tab the chat works on (the active tab when its first message was sent). */
  readonly tabId: number | null;
  readonly updatedAt: number;
  readonly running: boolean;
  /**
   * Whether the user archived it (Phase 11 Task 8, `agent-data.spec.ts` `CHAT_LIST_FILTERS`): the
   * `active` list hides it, the `archived` list shows it. `AgentState.chats` lists both.
   */
  readonly archived: boolean;
  /**
   * `agent.listChats` with a query only: where the query matched the chat's text (the user's and the
   * assistant's, never tool output). Absent when only the title matched.
   */
  readonly match?: ChatSearchMatch;
}

/** A tool call's card. Its output preview is untrusted page or third-party data: shown as inert text only. */
export interface AgentToolCardView {
  readonly callId: string;
  readonly toolName: string;
  /** The catalogue's label (or the MCP tool's). */
  readonly label: string;
  /** `requested` until main's broker has it; then the broker's status. */
  readonly status: 'requested' | ToolActivityStatus;
  /** The error code it ended with, `null` otherwise. */
  readonly code: ToolErrorCode | null;
  /** The input (JSON text), cut at `TOOL_CARD_INPUT_PREVIEW_CHARS`. */
  readonly inputPreview: string;
  /** The output main produced (the untrusted data's JSON text, or the error message), cut; `null` until there is one. */
  readonly outputPreview: string | null;
  /**
   * The card a `show_surface` call drew (`agent-surfaces.spec.ts`): the view main's broker checked
   * and resolved, never the runtime's announcement. Absent for every other call, and for a
   * `show_surface` call that was refused.
   */
  readonly surface?: AgentSurfaceView;
}

export type AgentMessageView =
  | {
      readonly kind: 'user';
      readonly id: string;
      /** What the user typed: the message, or a skill run's note (`''` without one). */
      readonly text: string;
      /** The skill this message ran (Task 7): the chat shows its name, never its template. Absent for a typed message. */
      readonly skill?: { readonly id: string; readonly name: string };
    }
  | {
      readonly kind: 'assistant';
      readonly id: string;
      readonly text: string;
      readonly tools: readonly AgentToolCardView[];
      /** Still streaming (the step hasn't ended). */
      readonly streaming: boolean;
      /**
       * The last message of a turn the model ended itself (`chat.finish` with `stop`). Absent on every
       * other message, and on all of a turn that was stopped, failed or cut off.
       */
      readonly finished?: boolean;
    };

export interface AgentUsageView {
  /** The last turn's tokens, summed over its steps (`null`: not reported). */
  readonly input: number | null;
  readonly output: number | null;
}

export interface AgentActiveChatView {
  readonly id: string;
  readonly title: string;
  readonly tabId: number | null;
  /** The latest `MAX_DISPLAY_ENTRIES` entries, oldest first. */
  readonly messages: readonly AgentMessageView[];
  /** Whether earlier entries were left out. */
  readonly truncated: boolean;
  readonly running: boolean;
  /** The last turn's failure (shown as a banner), `null` otherwise. */
  readonly error: string | null;
  /**
   * When that failure was the ChatGPT plan's (`agent-chatgpt.spec.ts`, `ChatgptFailure`: main's
   * reading of the answer, never the runtime's words), its reason (and `param` for `unsupported`):
   * `error` is then `chatgptFailureMessage(chatgptError)`, and the panel offers the reason's
   * recovery ("Manage usage" first for `usage-limit`, sign in again for `signed-out` and
   * `plan-usage-off`). `null` otherwise.
   */
  readonly chatgptError: ChatgptFailure | null;
  readonly usage: AgentUsageView | null;
  /** The context the next request starts from: the last step's input plus output tokens (`null`: unknown). */
  readonly contextTokens: number | null;
  /** The model's context window (`modelContextWindow`), `null` when unknown. */
  readonly contextWindow: number | null;
  /** The model the last turn used, `null` before one ran. */
  readonly modelId: AgentModelId | null;
  /** The tabs the user attached to this chat (Phase 11 Task 9), in ref order. */
  readonly attachments: readonly AgentAttachmentView[];
}

/** An approval request as the panel shows it (main's broker's view, field for field). */
export interface AgentApprovalView {
  readonly id: string;
  readonly chatId: string;
  readonly callId: string;
  readonly toolName: string;
  readonly label: string;
  readonly risk: AgentToolRisk;
  readonly origin: string | null;
  readonly pageUrl: string | null;
  /** The exact canonical input (JSON text), in full. */
  readonly input: string;
  readonly inputSha256: string;
  /** `execute_javascript`'s exact code, `null` for other tools. */
  readonly code: string | null;
  readonly grantable: boolean;
  /**
   * What the card says beside the input: `EXECUTE_JS_APPROVAL_NOTE` for `execute_javascript`,
   * `RUN_PROBES_APPROVAL_NOTE` for `run_visibility_probes`, `runAiSearchApprovalNote(engine, via)` of the
   * approved input for `run_ai_search` (Phase 12 Task 8); `null` otherwise.
   */
  readonly note: string | null;
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** A notice the panel shows once (refused sends), with the version it was raised at. */
export interface AgentNoticeView {
  readonly kind: Exclude<AgentSendResult, 'started'>;
  readonly message: string;
  readonly seq: number;
}

/** A skill the panel can run (Task 7; main's `SkillRegistry`): what the picker shows, never its template. */
export interface AgentSkillView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** What the skill adds about the page to what the AI provider is sent (`skillPageNote`): shown before it runs, with `skillChatNote`. */
  readonly pageNote: string;
  /** The fields the user may fill (each optional), in the skill's order. */
  readonly inputs: readonly { readonly slot: SkillInputSlot; readonly label: string; readonly placeholder: string | null }[];
  /** frost's own (read-only) skill, or the user's (Task 9's editor). */
  readonly builtin: boolean;
  /** The picker group (Phase 8 Task 4): a built-in's category, or `'yours'` for the user's own skills. */
  readonly category: SkillCategory | 'yours';
  /**
   * Whether the user has it switched on (Phase 8 Task 5; absent from `agent_skill_prefs` = on). A
   * switched-off skill is still listed here (the library shows it), but the picker and the palette
   * leave it out and `agent.send` refuses it (`unknown-skill`).
   */
  readonly enabled: boolean;
}

/**
 * A skill run, as `agent.send` takes it instead of text (Task 7): the skill's id and the inputs it
 * declares (`agent-ipc.schema.ts` bounds them). Main resolves the id, renders the skill with these
 * and the tab's page, and narrows the turn's tools to the skill's.
 */
export interface AgentSkillRequest {
  readonly skillId: string;
  /** The page of the chat's tab as the user saw it (`null`: that tab is closed), only compared: a skill's text names the page. */
  readonly page: PageRef | null;
  readonly userNote?: string | undefined;
  readonly targetQuery?: string | undefined;
}

export interface AgentState {
  /** Raised on every change. */
  readonly version: number;
  readonly setup: AgentSetupView;
  /** The skills that can run (Task 7), in the picker's order. */
  readonly skills: readonly AgentSkillView[];
  /** Every chat, most recently updated first (archived ones too, marked `archived`; never a `match`). */
  readonly chats: readonly AgentChatSummary[];
  /** The selected chat; `null` for a new, empty one. */
  readonly active: AgentActiveChatView | null;
  /** Whether any turn is running (one at a time, app-wide). */
  readonly running: boolean;
  /** The oldest pending approval (of any chat) and how many more wait behind it. */
  readonly approval: { readonly request: AgentApprovalView; readonly queued: number } | null;
  readonly notice: AgentNoticeView | null;
  /** Whether read tools run without asking (the grants page, Task 9). */
  readonly readToolsAllowed: boolean;
  /** Standing grants stored. */
  readonly grantsCount: number;
  /** Raised whenever the grants change (the grants page then reads `agent.listGrants` again; Task 9). */
  readonly grantsVersion: number;
  /** How long chats are kept on disk (Task 9, `agent-data.spec.ts`). */
  readonly chatRetention: ChatRetention;
  /** The MCP servers and whether they may be used (Task 10, `agent-mcp.spec.ts`). Never a token or an environment value. */
  readonly mcp: AgentMcpView;
  /**
   * The tabs attached to the new chat (Phase 11 Task 9; `chatId` `null` in `agent.attachTab`): a
   * typed message from the draft composer moves them to the chat it starts (a skill run never does);
   * selecting another existing chat drops them.
   */
  readonly draftAttachments: readonly AgentAttachmentView[];
}

/** What a refused send says (the panel shows it as a notice). */
export const AGENT_NOTICE_MESSAGES: Readonly<Record<AgentNoticeView['kind'], string>> = {
  busy: 'The agent is already answering. Stop it or wait for it to finish.',
  /** On the `chatgpt` route the notice says `CHATGPT_SETUP_MESSAGES[chatgptSetupReason(…)]` instead (`agent-chatgpt.spec.ts`). */
  'setup-needed': 'Add a key for the selected model route in the agent settings first.',
  /** Unreachable in this build (the agent is never gated); no plan is named. */
  'not-entitled': 'The agent is turned off in this build.',
  'no-tab': 'Open a tab for the agent to work on first.',
  'unknown-chat': 'That chat is no longer available.',
  invalid: 'Type a message first.',
  unavailable: 'The agent could not be started. Try again.',
  'unknown-skill': 'That skill is no longer available.',
  'page-changed': 'Nothing sent: the page changed. Run the skill again.',
};

/** Re-exported for the panel's approval buttons. */
export type { ApprovalDecision };

// ---- Phase 11 Task 9: @-attached tabs (`agent-attach.feature.md`, Decision 11) -----------------

/** Longest title the attach menu and a chip show (characters; main cuts it). */
export const ATTACHABLE_TAB_TITLE_MAX_CHARS = 80;
/** Most tabs `agent.attachableTabs` lists. */
export const MAX_ATTACHABLE_TABS = 50;
/** Longest origin an attachment carries (characters). */
export const ATTACHMENT_ORIGIN_MAX_CHARS = 2048;

/**
 * An open web tab the user may attach (`agent.attachableTabs`): main's tab id, its title cut to
 * `ATTACHABLE_TAB_TITLE_MAX_CHARS` and its origin. Web (`http(s)`) tabs only; never the chat's own
 * tab or one already attached. The title is untrusted page text: shown as React text only.
 */
export interface AgentAttachableTab {
  readonly tabId: number;
  readonly title: string;
  readonly origin: string;
}

/**
 * An attachment's state now: `ready` (the tab still shows the page it was attached at, fragment
 * aside), `changed` (it left that page: reads answer `expired` until the user attaches it again),
 * `closed` (the tab is gone). `changed` and `closed` are sticky: a tab that comes back stays so
 * until attached again.
 */
export const AGENT_ATTACHMENT_STATES = ['ready', 'changed', 'closed'] as const;
export type AgentAttachmentState = (typeof AGENT_ATTACHMENT_STATES)[number];

/** A chip in the composer: the ref the model reads it by, its origin and its (cut, untrusted) title. */
export interface AgentAttachmentView {
  readonly ref: AttachedTabRef;
  readonly origin: string;
  readonly title: string;
  readonly state: AgentAttachmentState;
}

/**
 * `agent.attachTab`'s answer: `attached` (also renewing the same tab's `changed` / `closed`
 * attachment); `not-attachable` (no such open web tab, the chat's own tab, or its page is no longer
 * on the origin the menu showed); `already-attached` (and still `ready`); `full`
 * (`MAX_CHAT_ATTACHMENTS`); `unknown-chat`.
 */
export const AGENT_ATTACH_RESULTS = ['attached', 'not-attachable', 'already-attached', 'full', 'unknown-chat'] as const;
export type AgentAttachResult = (typeof AGENT_ATTACH_RESULTS)[number];
