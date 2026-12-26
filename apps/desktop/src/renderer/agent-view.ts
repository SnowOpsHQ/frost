import {
  AGENT_ANSWER_MESSAGES,
  AGENT_APPROVAL_WORDS,
  AGENT_CHAT_DAYS,
  AGENT_CLI_MODEL_LABELS,
  AGENT_CLI_WORDS,
  AGENT_EMPTY_AUDIT_WORDS,
  AGENT_EMPTY_FINDINGS,
  AGENT_KEY_PROTECTION_MESSAGES,
  AGENT_KEY_SET_LABEL,
  AGENT_KEY_SLOT_LABELS,
  AGENT_KEY_UNSET_LABEL,
  AGENT_LEAD_MAX_CHARS,
  AGENT_MCP_APPROVAL_NOTE,
  AGENT_MODEL_LABELS,
  AGENT_MODEL_LOGOS,
  AGENT_MODEL_PROVIDER_LABELS,
  AGENT_REASONING_HINT,
  AGENT_REASONING_LABELS,
  AGENT_REASONING_OPENAI_OFF_LABEL,
  AGENT_REASONING_UNAVAILABLE,
  AGENT_ROUTE_GROUP_LABELS,
  AGENT_ROUTE_LABELS,
  AGENT_ROUTE_SHORT_LABELS,
  AGENT_SET_KEY_MESSAGES,
  AGENT_SETTINGS_WORDS,
  AGENT_SKILL_JOBS,
  AGENT_SKILL_OTHER_JOB,
  AGENT_TOOL_STATUS_LABELS,
  AGENT_TRACE_OTHER,
  AGENT_TRACE_STATE_TITLES,
  AGENT_TRACE_TITLES,
  type AgentLogoName,
} from '@app/specs/agent-panel.spec';
import { isReasoningEffort, type ReasoningEffort } from '@app/specs/agent-reasoning.spec';
import { CREDENTIAL_SLOTS, routeCredentialSlot, type CredentialSlot } from '@app/specs/agent-proxy.spec';
import {
  CHATGPT_SIGN_IN_ERROR_MESSAGES,
  CHATGPT_UI,
  chatgptFailureMessage,
  chatgptSetupReason,
  isChatgptModelId,
  type ChatgptAccountView,
  type ChatgptAuthState,
  type ChatgptFailure,
  type ChatgptModelView,
  type ChatgptPlanUsage,
  type ChatgptSetupReason,
  type ChatgptSignInResult,
  type ChatgptSignOutResult,
} from '@app/specs/agent-chatgpt.spec';
import {
  MCP_SAVE_MESSAGES,
  MCP_SETTINGS_WORDS,
  MCP_START_MESSAGES,
  MCP_STATUS_LABELS,
  MCP_TOKEN_MESSAGES,
  MCP_UNTRUSTED_LABEL,
  mcpServerIdOf,
  type AgentMcpServerView,
  type AgentMcpView,
  type McpSaveResult,
  type McpStartResult,
  type McpTokenResult,
} from '@app/specs/agent-mcp.spec';
import type {
  AgentActiveChatView,
  AgentAnswerResult,
  AgentApprovalView,
  AgentChatSummary,
  AgentNoticeView,
  AgentSetKeyResult,
  AgentMessageView,
  AgentSetupView,
  AgentSkillRequest,
  AgentSkillView,
  AgentState,
  AgentToolCardView,
} from '@app/specs/agent-session.spec';
import { SKILL_ACTING_TOOLS, SKILL_CATEGORIES, SKILL_CATEGORY_LABELS, SKILL_INPUT_SLOTS, SKILL_SLOT_MAX_CHARS, SKILL_SLOT_NAMES, SKILL_USER_GROUP_LABEL, SKILL_USER_MARK, SKILL_WARNINGS, templateSlots, type SkillInputSlot, type SkillSlotName } from '@app/specs/skills.spec';
import type { TabState } from '@app/specs/browser.spec';
import { pageRefOf, type PageRef } from '@app/specs/page-ref.spec';
import {
  AGENT_TOOL_NAMES,
  AGENT_TOOLS,
  ALLOWED_MODEL_IDS,
  CLI_EXECUTABLES,
  CLI_ROUTES,
  HTTP_MODEL_ROUTES,
  MODEL_PROVIDERS,
  UNSAFE_INPUT_CHARS,
  cliModelId,
  isAgentToolName,
  isAllowedModelId,
  isCliModelId,
  isCliRoute,
  isMcpToolName,
  modelProvider,
  routeModelId,
  type AgentModelId,
  type AgentToolName,
  type AgentToolRisk,
  type CliRoute,
  type ModelRoute,
} from '@app/specs/agent-tools.spec';
import {
  AGENT_SAVE_SKILL_MESSAGES,
  CHAT_EXPORT_MESSAGES,
  CHAT_RETENTION_HINTS,
  CHAT_RETENTION_LABELS,
  CHAT_RETENTIONS,
  DEFAULT_CHAT_RETENTION,
  filterSkills,
  SKILL_BUILTIN_LABEL,
  SKILL_USER_LABEL,
  type AgentDeleteAllChatsResult,
  type AgentGrantView,
  type AgentSaveSkillResult,
  type AgentSkillDetail,
  type AgentSkillDraft,
  type ChatExportResult,
  type ChatListFilter,
  type ChatRetention,
  type ChatSearchMatch,
  type SkillEditorField,
} from '@app/specs/agent-data.spec';

import type { SeoAudit } from '@app/seo-core';
import { findingsToFix } from '@app/specs/audit-summary.spec';
import { NOT_INDEXABLE_LABEL, SCORE_BANDS, SEO_CATEGORY_LABELS, SEO_SEVERITIES, type SeoSeverity } from '@app/specs/seo-rules.spec';

// The agent panel's view model (spec `agent-panel.spec.ts`; acceptance `agent-panel.feature.md`):
// pure functions from main's `AgentState` (`agent-session.spec.ts`) to what the components draw.
// No React, no IPC. Everything page- or model-derived stays a string the components render as
// React text (never HTML); nothing here ever sees a key.

// ---- Tool cards ------------------------------------------------------------------------------

/** A status chip's tone (its colour in agent.css). */
export type ToolTone = 'pending' | 'running' | 'ok' | 'denied' | 'failed' | 'expired';

export interface ToolCardModel {
  readonly callId: string;
  readonly toolName: string;
  readonly label: string;
  readonly status: AgentToolCardView['status'];
  readonly statusLabel: string;
  readonly tone: ToolTone;
  /** Whether the call is an MCP server's (untrusted) tool. */
  readonly untrusted: boolean;
  readonly input: string;
  /** The output preview (untrusted data or the error message), `null` until there is one. */
  readonly output: string | null;
  /** The trace row's words (plan `docs/plans/agent-ai-elements.md`, Decision 6; `traceTitle`). */
  readonly title: string;
  /** The trace row's icon (`traceIcon`). */
  readonly icon: TraceIcon;
}

/** A trace row's icon: a spinner, a check, a cross, a slash (denied or expired) or a clock (waiting for the user). */
export type TraceIcon = 'running' | 'done' | 'failed' | 'stopped' | 'waiting';

const TRACE_ICONS: Readonly<Record<AgentToolCardView['status'], TraceIcon>> = {
  requested: 'running',
  'awaiting-approval': 'waiting',
  running: 'running',
  done: 'done',
  denied: 'stopped',
  failed: 'failed',
  expired: 'stopped',
};

export function traceIcon(status: AgentToolCardView['status']): TraceIcon {
  return TRACE_ICONS[status] ?? 'failed';
}

/**
 * A trace row's words (Decision 6): a frost tool's own title for what the call is doing (`doing` until
 * it ends, `done`, `failed`); another tool's verb, then its label; a call that was not run (waiting,
 * denied, expired), its state, then the tool's label.
 */
export function traceTitle(card: Pick<AgentToolCardView, 'toolName' | 'label' | 'status'>): string {
  if (card.status === 'awaiting-approval' || card.status === 'denied' || card.status === 'expired') return `${AGENT_TRACE_STATE_TITLES[card.status]}: ${card.label}`;
  const phase = card.status === 'done' ? 'done' : card.status === 'requested' || card.status === 'running' ? 'doing' : 'failed';
  return isAgentToolName(card.toolName) ? AGENT_TRACE_TITLES[card.toolName][phase] : `${AGENT_TRACE_OTHER[phase]}: ${card.label}`;
}

const TONES: Readonly<Record<AgentToolCardView['status'], ToolTone>> = {
  requested: 'pending',
  'awaiting-approval': 'pending',
  running: 'running',
  done: 'ok',
  denied: 'denied',
  failed: 'failed',
  expired: 'expired',
};

export function toolStatusLabel(status: AgentToolCardView['status']): string {
  return AGENT_TOOL_STATUS_LABELS[status] ?? AGENT_TOOL_STATUS_LABELS.failed;
}

export function toolCardModel(card: AgentToolCardView): ToolCardModel {
  return {
    callId: card.callId,
    toolName: card.toolName,
    label: card.label,
    status: card.status,
    statusLabel: toolStatusLabel(card.status),
    tone: TONES[card.status] ?? 'failed',
    untrusted: isMcpToolName(card.toolName),
    input: card.inputPreview,
    output: card.outputPreview,
    title: traceTitle(card),
    icon: traceIcon(card.status),
  };
}

// ---- Approval cards --------------------------------------------------------------------------

export interface ApprovalCardModel {
  readonly id: string;
  readonly toolName: string;
  readonly title: string;
  readonly label: string;
  /** The page the call acts on (without its fragment); for an address on another site, the page on screen; else `null`. */
  readonly pageUrl: string | null;
  readonly origin: string | null;
  /** `execute_javascript`'s exact code, shown in full as code; `null` for other tools. */
  readonly code: string | null;
  /** The exact input (JSON text), in full; `null` when the code block already shows all of it. */
  readonly input: string | null;
  /** What the card says beside the code (`EXECUTE_JS_APPROVAL_NOTE`) or for an untrusted tool. */
  readonly note: string | null;
  /** Whether "Always allow on this site" is offered (`grantable` only). */
  readonly showAlways: boolean;
  readonly untrusted: boolean;
  /** "N more waiting", or `null` when this is the only one. */
  readonly queuedText: string | null;
  /** `navigate`'s full destination URL (its "Opens" line), `null` for other tools. */
  readonly destination: string | null;
  /** The destination taken apart (`approvalAddress`); `null` for other tools and an address that can't be read. */
  readonly address: ApprovalAddress | null;
  /** The site the call acts on, as the browser reads it, always in view; `null` when it names none. */
  readonly site: ApprovalSite | null;
  /** Whether the lines above already say everything the input holds, so it can fold (`Exact input`). */
  readonly inputFolds: boolean;
  /** The chat asking, named when it isn't the one on screen (`null`: it is, or unknown). */
  readonly askingChat: string | null;
}

export interface ApprovalSite {
  readonly name: string;
  readonly sameSite: boolean | null;
  readonly secure: boolean;
}

/** `navigate`'s destination, taken apart by the URL parser that will load it, never by how it reads. */
export interface ApprovalAddress {
  /** The address exactly as asked for, in three parts, `host` the one that names the site (`''` when the text doesn't show it plainly). */
  readonly before: string;
  readonly host: string;
  readonly after: string;
  /** The site as the browser reads it (punycode, with a port that isn't the default). */
  readonly site: string;
  /** Whether that is the site of the page the tab shows (one origin: scheme, host and port); `null` when there is no page to compare. */
  readonly sameSite: boolean | null;
  readonly secure: boolean;
  readonly path: string;
  /** A sign-in name, the query and the fragment, as written; `null` when the address carries none. */
  readonly data: string | null;
}

/** A page's origin (scheme, host and port), or `null` for one with none to compare (`about:blank`, a file). */
function originOf(url: string | null): string | null {
  try {
    const origin = url === null ? 'null' : new URL(url).origin;
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

export function approvalAddress(destination: string | null, pageUrl: string | null): ApprovalAddress | null {
  if (destination === null) return null;
  let url: URL;
  try {
    url = new URL(destination);
  } catch {
    return null;
  }
  if (url.host === '') return null;
  // Emphasised only when the text itself starts with the scheme and that host: `https://good.example@evil.example`
  // and a host the parser rewrites get no emphasis, and the Site line says the real one.
  const start = `${url.protocol}//`;
  const plain = destination.toLowerCase().startsWith(`${start}${url.host}`) && /^(?:$|[/?#:])/.test(destination.slice(start.length + url.host.length));
  const end = plain ? start.length + url.host.length : 0;
  const page = originOf(pageUrl);
  const signIn = url.username !== '' || url.password !== '' ? `${url.username}${url.password !== '' ? `:${url.password}` : ''}@` : '';
  const data = [signIn, url.search, url.hash].filter((part) => part !== '').join(' ');
  return {
    before: plain ? destination.slice(0, start.length) : destination,
    host: destination.slice(plain ? start.length : 0, end),
    after: plain ? destination.slice(end) : '',
    site: url.host,
    sameSite: page === null ? null : page === url.origin,
    secure: url.protocol === 'https:',
    path: url.pathname,
    data: data === '' ? null : data,
  };
}

/** Whether the input is `navigate`'s address and nothing else. */
function inputIsOnlyUrl(input: string): boolean {
  try {
    const value: unknown = JSON.parse(input);
    return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'url');
  } catch {
    return false;
  }
}

/**
 * Where the panel is: the chat on screen, every chat's title (to name another chat asking) and tab, and the tab
 * on screen, which `navigate`'s destination is compared with when the asking chat works in it (main's request
 * names no page for `navigate`).
 */
export interface ApprovalContext {
  readonly activeChatId: string | null;
  readonly chats: readonly Pick<AgentChatSummary, 'id' | 'title' | 'tabId'>[];
  readonly tab: { readonly id: number; readonly url: string } | null;
}

/** The tab on screen when the asking chat works in it, else `null` (another tab, or not known). */
function shownTabOf(request: AgentApprovalView, context: ApprovalContext | undefined): ApprovalContext['tab'] {
  const tab = context?.tab ?? null;
  return tab !== null && context?.chats.find((chat) => chat.id === request.chatId)?.tabId === tab.id ? tab : null;
}

/** Where a request acts, for its title: the page URL, else the origin, else "this page". */
const placeOf = (request: AgentApprovalView): string => request.pageUrl ?? request.origin ?? 'this page';

/** The card's question, per tool (frost's own words). */
export function approvalTitle(request: AgentApprovalView, inShownTab = false): string {
  switch (request.toolName) {
    case 'navigate':
      // The address stands right under the title, its site emphasised and named on its own line.
      if (approvalAddress(destinationOf(request), null) !== null) return inShownTab ? AGENT_APPROVAL_WORDS.openAddress : AGENT_APPROVAL_WORDS.openAddressElsewhere;
      return `Allow navigation to ${request.origin ?? 'this address'}?`;
    case 'click':
      return `Allow click on ${placeOf(request)}?`;
    case 'execute_javascript':
      return `Run this JavaScript on ${placeOf(request)}?`;
    case 'run_visibility_probes':
      return `Fetch ${placeOf(request)} as search and AI crawlers would?`;
    default:
      if (isMcpToolName(request.toolName) || request.risk === 'external') return `${request.label}: allow "${mcpToolPartOf(request.toolName)}"?`;
      return request.pageUrl !== null || request.origin !== null ? `Allow "${request.label}" on ${placeOf(request)}?` : `Allow "${request.label}"?`;
  }
}

/** The tool part of an MCP tool name (`mcp__<server>__<tool>`), else the name. */
function mcpToolPartOf(toolName: string): string {
  const server = mcpServerIdOf(toolName);
  return server === null ? toolName : toolName.slice(`mcp__${server}__`.length);
}

/** Whether the input holds only `code` (so the code block shows all of it). */
function inputIsOnlyCode(input: string): boolean {
  try {
    const value: unknown = JSON.parse(input);
    return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'code');
  } catch {
    return false;
  }
}

/** `navigate`'s destination: the input's `url` string, exactly as main will be asked to load it. */
function destinationOf(request: AgentApprovalView): string | null {
  if (request.toolName !== 'navigate') return null;
  try {
    const value: unknown = JSON.parse(request.input);
    const url = typeof value === 'object' && value !== null ? (value as { url?: unknown }).url : undefined;
    return typeof url === 'string' ? url : null;
  } catch {
    return null;
  }
}

/** The asking chat's title when it isn't the chat on screen. */
function askingChatOf(request: AgentApprovalView, context: ApprovalContext | undefined): string | null {
  if (context === undefined || request.chatId === context.activeChatId) return null;
  const title = context.chats.find((chat) => chat.id === request.chatId)?.title.trim() ?? '';
  return title === '' ? 'another chat' : title;
}

export function approvalCardModel(approval: { readonly request: AgentApprovalView; readonly queued: number }, context?: ApprovalContext): ApprovalCardModel {
  const { request, queued } = approval;
  const untrusted = isMcpToolName(request.toolName) || request.risk === 'external';
  const code = request.toolName === 'execute_javascript' ? request.code : null;
  const destination = destinationOf(request);
  const shown = shownTabOf(request, context);
  const address = approvalAddress(destination, shown?.url ?? null);
  // Every other tool acts on the page main names: its site too stands apart from an address of any length.
  const acting = address ?? (destination === null ? approvalAddress(request.pageUrl ?? request.origin, null) : null);
  return {
    id: request.id,
    toolName: request.toolName,
    title: approvalTitle(request, shown !== null),
    label: request.label,
    pageUrl: address === null ? request.pageUrl : address.sameSite === false ? (shown?.url ?? null) : null,
    origin: request.origin,
    code,
    input: code !== null && inputIsOnlyCode(request.input) ? null : request.input,
    note: request.note ?? (untrusted ? AGENT_MCP_APPROVAL_NOTE : null),
    showAlways: request.grantable === true,
    untrusted,
    queuedText: queued > 0 ? `${queued} more waiting` : null,
    destination,
    address,
    site: acting === null ? null : { name: acting.site, sameSite: acting.sameSite, secure: acting.secure },
    inputFolds: address !== null && inputIsOnlyUrl(request.input),
    askingChat: askingChatOf(request, context),
  };
}

/** What the card says after an answer that didn't take, or `null` (it did). */
export function answerMessage(result: AgentAnswerResult): string | null {
  return result === 'answered' || result === 'granted' ? null : (AGENT_ANSWER_MESSAGES[result] ?? AGENT_ANSWER_MESSAGES.invalid);
}

// ---- Context meter ---------------------------------------------------------------------------

export interface ContextMeterModel {
  readonly tokens: number;
  readonly window: number | null;
  /** 0–100, `null` without a window. */
  readonly percent: number | null;
  readonly text: string;
  /** The words under the message box: `0% used`, or the tokens without a window. */
  readonly short: string;
  readonly level: 'ok' | 'high' | 'full';
}

/** `n` tokens, short: `950`, `12.3k`, `1M`, `1.25M`. */
export function formatTokens(n: number): string {
  const value = Math.max(0, Math.round(n));
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${trim(value / 1000, value < 100_000 ? 1 : 0)}k`;
  return `${trim(value / 1_000_000, 2)}M`;
}

function trim(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.?0+$/, '');
}

/** The meter for the selected chat, or `null` before a step reported its usage. */
export function contextMeter(active: Pick<AgentActiveChatView, 'contextTokens' | 'contextWindow'> | null): ContextMeterModel | null {
  if (active === null || active.contextTokens === null || !Number.isFinite(active.contextTokens)) return null;
  const tokens = Math.max(0, active.contextTokens);
  const window = active.contextWindow !== null && Number.isFinite(active.contextWindow) && active.contextWindow > 0 ? active.contextWindow : null;
  if (window === null) return { tokens, window: null, percent: null, text: `${formatTokens(tokens)} tokens in context`, short: `${formatTokens(tokens)} tokens`, level: 'ok' };
  const percent = Math.min(100, Math.round((tokens / window) * 100));
  const level = percent >= 95 ? 'full' : percent >= 75 ? 'high' : 'ok';
  return { tokens, window, percent, text: `${formatTokens(tokens)} of ${formatTokens(window)} tokens (${percent}%)`, short: `${percent}% used`, level };
}

// ---- Settings --------------------------------------------------------------------------------

export const routeLabel = (route: ModelRoute): string => AGENT_ROUTE_LABELS[route] ?? route;
/** A catalogue lab or the maker of a local program. Never infer a logo from a display name. */
export function modelLogo(modelId: AgentModelId): AgentLogoName | null {
  if (isChatgptModelId(modelId)) return AGENT_MODEL_LOGOS.chatgpt;
  if (isCliModelId(modelId)) return AGENT_MODEL_LOGOS[cliRouteOf(modelId)];
  const provider = modelProvider(modelId);
  return provider === null ? null : AGENT_MODEL_LOGOS[provider];
}

/** A model's name: the catalogue's, or for a ChatGPT model its account list's `display_name` (`setup.chatgpt.models`). */
export function modelLabel(modelId: AgentModelId, chatgptModels: readonly ChatgptModelView[] = []): string {
  if (isAllowedModelId(modelId)) return AGENT_MODEL_LABELS[modelId] ?? modelId;
  // A CLI route's one model, named by its program (`agent-cli-panel.feature.md`, cli-model-label).
  if (isCliModelId(modelId)) return AGENT_CLI_MODEL_LABELS[cliRouteOf(modelId)];
  return chatgptModels.find((model) => model.id === modelId)?.label ?? modelId;
}
/** The message box's short name: a Claude model without its family's name (`Sonnet 5.5`); any other model's as it is. */
export function modelShortLabel(modelId: AgentModelId, chatgptModels: readonly ChatgptModelView[] = []): string {
  const label = modelLabel(modelId, chatgptModels);
  return modelProvider(modelId) === 'anthropic' ? label.replace(/^Claude /, '') : label;
}
/** The CLI route a CLI model id (`<route>/default`) belongs to. */
const cliRouteOf = (modelId: string): CliRoute => CLI_ROUTES.find((route) => cliModelId(route) === modelId) ?? CLI_ROUTES[0];
export const slotLabel = (slot: CredentialSlot): string => AGENT_KEY_SLOT_LABELS[slot] ?? slot;
/** The key slot the route uses, `null` for the `chatgpt` route (a sign-in, not a key). */
export const slotForRoute = (route: ModelRoute): CredentialSlot | null => routeCredentialSlot(route);

export interface RouteOptionGroup {
  readonly label: string;
  readonly options: readonly { readonly value: ModelRoute; readonly label: string }[];
}

/**
 * Every route, in two groups (`agent-cli-panel.feature.md`, cli-route-options): those with a key or the
 * ChatGPT plan (a sign-in rather than a key), then the programs installed on this computer.
 */
export function routeOptionGroups(): readonly RouteOptionGroup[] {
  return [
    { label: AGENT_ROUTE_GROUP_LABELS.http, options: HTTP_MODEL_ROUTES.map((value) => ({ value, label: routeLabel(value) })) },
    { label: AGENT_ROUTE_GROUP_LABELS.cli, options: CLI_ROUTES.map((value) => ({ value, label: routeLabel(value) })) },
  ];
}

/** Every route, flat, in `routeOptionGroups`' order. */
export function routeOptions(): readonly { readonly value: ModelRoute; readonly label: string }[] {
  return routeOptionGroups().flatMap((group) => group.options);
}

/** The model choices: exactly the setup's `allowedModels` (what the selected route serves; on `chatgpt` the account's list, by its names). */
export function modelOptions(setup: Pick<AgentSetupView, 'allowedModels'> & Partial<Pick<AgentSetupView, 'chatgpt'>>): readonly { readonly value: AgentModelId; readonly label: string }[] {
  const listed = setup.chatgpt?.models ?? [];
  return setup.allowedModels.map((value) => ({ value, label: modelLabel(value, listed) }));
}

/** One model select group: a provider's heading (`null` for a ChatGPT account's list) and its models. */
export interface ModelOptionGroup {
  readonly label: string | null;
  readonly options: readonly { readonly value: AgentModelId; readonly label: string }[];
}

/**
 * The model choices grouped by provider (Phase 8 Task 7): exactly `modelOptions`, one group per
 * provider that has a model, in `MODEL_PROVIDERS` order under `AGENT_MODEL_PROVIDER_LABELS`, each in
 * the setup's order; a ChatGPT account's models (no catalogue provider) as one unlabelled group.
 */
export function modelOptionGroups(setup: Pick<AgentSetupView, 'allowedModels'> & Partial<Pick<AgentSetupView, 'chatgpt'>>): readonly ModelOptionGroup[] {
  const options = modelOptions(setup);
  const groups: ModelOptionGroup[] = [];
  for (const provider of MODEL_PROVIDERS) {
    const members = options.filter((option) => modelProvider(option.value) === provider);
    if (members.length > 0) groups.push({ label: AGENT_MODEL_PROVIDER_LABELS[provider], options: members });
  }
  const other = options.filter((option) => modelProvider(option.value) === null);
  if (other.length > 0) groups.push({ label: null, options: other });
  return groups;
}

/** A level's name in the reasoning select: on an OpenAI model `off` reads "Minimal" (what it is sent as). */
export function reasoningLabel(level: ReasoningEffort, modelId: AgentModelId): string {
  return level === 'off' && modelProvider(modelId) === 'openai' ? AGENT_REASONING_OPENAI_OFF_LABEL : AGENT_REASONING_LABELS[level];
}

/** The reasoning select as the settings paint it (Phase 8 Task 9). */
export interface ReasoningSelectModel {
  /** The level in effect (main reduced a stored level the model lacks to `auto`). */
  readonly value: ReasoningEffort;
  readonly options: readonly { readonly value: ReasoningEffort; readonly label: string }[];
  /** Only `auto` to choose: the select is shown but cannot be changed. */
  readonly disabled: boolean;
  /** Why only `auto` is offered, when that is so. */
  readonly unavailable: string | null;
  readonly hint: string;
}

/**
 * The reasoning select for the setup's model: exactly the levels main offers it
 * (`setup.reasoning.levels`, `auto` first), showing the level in effect. Read from the setup on every
 * render, so switching the model changes the choices at once. A level the list lacks reads `auto`.
 */
export function reasoningSelect(setup: Pick<AgentSetupView, 'modelId' | 'reasoning'>): ReasoningSelectModel {
  const levels: readonly ReasoningEffort[] = setup.reasoning.levels.length > 0 ? setup.reasoning.levels : ['auto'];
  const onlyAuto = levels.every((level) => level === 'auto');
  return {
    value: levels.includes(setup.reasoning.effort) ? setup.reasoning.effort : 'auto',
    options: levels.map((value) => ({ value, label: reasoningLabel(value, setup.modelId) })),
    disabled: onlyAuto,
    unavailable: onlyAuto ? AGENT_REASONING_UNAVAILABLE : null,
    hint: AGENT_REASONING_HINT,
  };
}

/** What a reasoning select value is: one of the levels, else `null` (a label or a provider's value is no choice). */
export const reasoningChoice = (value: string): ReasoningEffort | null => (isReasoningEffort(value) ? value : null);

/**
 * The model to keep when switching to `route`: the current one if it serves it, else its first. On
 * `chatgpt` only the account's last list counts (`chatgptModels`, in the server's order): `null`
 * when it is empty (main would refuse the pair).
 */
export function modelForRoute(route: ModelRoute, current: AgentModelId, chatgptModels: readonly ChatgptModelView[] = []): AgentModelId | null {
  // A CLI route has one model: the program's own default (`cliModelId`).
  if (isCliRoute(route)) return cliModelId(route);
  if (route === 'chatgpt') return chatgptModels.some((model) => model.id === current) ? current : (chatgptModels[0]?.id ?? null);
  if (routeModelId(route, current) !== null) return current;
  return ALLOWED_MODEL_IDS.find((id) => routeModelId(route, id) !== null) ?? null;
}

/**
 * A CLI route's program line (`agent-cli-panel.feature.md`, cli-detection-wording): its executable's
 * name and whether main found it (`AgentSetupView.ready`). Never says the program is signed in.
 */
export function cliProgramLine(route: CliRoute, found: boolean): string {
  return `${CLI_EXECUTABLES[route]} ${found ? AGENT_CLI_WORDS.found : AGENT_CLI_WORDS.missing}`;
}

/**
 * What picking `route` in the settings does: store it with the model to keep (`set`), or, for the
 * ChatGPT plan before the account listed a model, only show its sign-in (`preview`: nothing is
 * stored, since main refuses a `chatgpt` pair without a listed model); `none` if nothing can be set.
 */
export type RouteChoice = { readonly kind: 'set'; readonly route: ModelRoute; readonly modelId: AgentModelId } | { readonly kind: 'preview'; readonly route: 'chatgpt' } | { readonly kind: 'none' };
export function routeChoice(route: ModelRoute, setup: Pick<AgentSetupView, 'modelId' | 'chatgpt'>): RouteChoice {
  const modelId = modelForRoute(route, setup.modelId, setup.chatgpt.models);
  if (modelId !== null) return { kind: 'set', route, modelId };
  return route === 'chatgpt' ? { kind: 'preview', route } : { kind: 'none' };
}

/**
 * While the settings preview the ChatGPT plan (picked before a model was listed): the model to store
 * once the account lists one (its first), else `null` (keep previewing).
 */
export function previewModel(setup: Pick<AgentSetupView, 'route' | 'chatgpt'>): AgentModelId | null {
  if (setup.route === 'chatgpt') return null;
  return setup.chatgpt.models[0]?.id ?? null;
}

/** The key slots in the order the settings list them: the selected route's first. */
export function keySlotsFor(route: ModelRoute): readonly CredentialSlot[] {
  const first = slotForRoute(route);
  return first === null ? CREDENTIAL_SLOTS : [first, ...CREDENTIAL_SLOTS.filter((slot) => slot !== first)];
}

export const keyStateLabel = (set: boolean): string => (set ? AGENT_KEY_SET_LABEL : AGENT_KEY_UNSET_LABEL);
export const protectionMessage = (setup: Pick<AgentSetupView, 'protection'>): string => AGENT_KEY_PROTECTION_MESSAGES[setup.protection] ?? AGENT_KEY_PROTECTION_MESSAGES.unavailable;
export const setKeyMessage = (result: AgentSetKeyResult): string => AGENT_SET_KEY_MESSAGES[result] ?? AGENT_SET_KEY_MESSAGES.failed;

/**
 * The agent process's isolation, said plainly and never more than is in effect: the network line
 * from the runtime's own report, and a file sandbox only when one is.
 */
export function isolationLine(setup: Pick<AgentSetupView, 'isolation' | 'runtime'>): string {
  const { isolation, runtime } = setup;
  if (!isolation.networkGlobalsRemoved && runtime.status !== 'ready') return 'Agent process: not started yet; it starts with your first message';
  // Its network functions (the globals), not all network access: it is not OS-sandboxed. The file
  // sandbox isn't in effect because Electron 45 doesn't enforce Node's permission model there.
  const network = isolation.networkGlobalsRemoved ? 'network functions removed' : 'some network functions could not be removed';
  const files = isolation.fileSandbox ? 'File sandbox: in effect' : 'File sandbox: not in effect';
  return `Agent process: ${network}. ${files}`;
}

export function runtimeLine(runtime: AgentSetupView['runtime']): string {
  switch (runtime.status) {
    case 'ready':
      return 'Running';
    case 'starting':
      return 'Starting…';
    case 'crashed':
      return 'Stopped after repeated failures; it starts again with your next message';
    default:
      return runtime.lastFailure === null ? 'Not started' : 'Stopped; it restarts with your next message';
  }
}

export interface ChecklistItem {
  readonly id: 'route' | 'model' | 'key' | 'keychain' | 'program' | 'isolation';
  readonly label: string;
  readonly value: string;
  readonly ok: boolean;
}

/** The setup checklist (the settings page and the empty chat's hint). */
export function setupChecklist(setup: AgentSetupView): readonly ChecklistItem[] {
  // A CLI route keeps no key and has no sign-in in frost: its line is the program (cli-setup-checklist).
  if (isCliRoute(setup.route)) {
    return [
      { id: 'route', label: 'Model route', value: routeLabel(setup.route), ok: true },
      { id: 'model', label: 'Model', value: modelLabel(setup.modelId), ok: setup.allowedModels.includes(setup.modelId) },
      { id: 'program', label: AGENT_CLI_WORDS.checklistLabel, value: cliProgramLine(setup.route, setup.ready), ok: setup.ready },
      { id: 'isolation', label: 'Isolation', value: isolationLine(setup), ok: setup.isolation.networkGlobalsRemoved },
    ];
  }
  const slot = slotForRoute(setup.route);
  const hasKey = slot !== null && setup.keys[slot] === true;
  return [
    { id: 'route', label: 'Model route', value: routeLabel(setup.route), ok: true },
    { id: 'model', label: 'Model', value: modelLabel(setup.modelId, setup.chatgpt.models), ok: setup.allowedModels.includes(setup.modelId) },
    // On the `chatgpt` route this line is the sign-in's state, not a key.
    slot === null
      ? { id: 'key', label: routeLabel(setup.route), value: chatgptChecklistValue(setup.chatgpt.account), ok: setup.ready }
      : { id: 'key', label: slotLabel(slot), value: keyStateLabel(hasKey), ok: hasKey || setup.ready },
    { id: 'keychain', label: 'Key storage', value: protectionMessage(setup), ok: setup.protection === 'os' },
    { id: 'isolation', label: 'Isolation', value: isolationLine(setup), ok: setup.isolation.networkGlobalsRemoved },
  ];
}

// ---- ChatGPT plan (`agent-chatgpt.spec.ts`, `CHATGPT_UI`; plan Task 5) -------------------------
// The renderer sees only `ChatgptAccountView` (state, email, plan usage, the notice flag, the last
// sign-in failure) and the account's model list: never a token, a client id or a host id.

/** The sign-in's line in the setup checklist (in place of a key). */
export function chatgptChecklistValue(account: Pick<ChatgptAccountView, 'state' | 'planUsage'>): string {
  if (account.state === 'signed-in' && account.planUsage !== 'on') return CHATGPT_UI.checklist.planUsageOff;
  return CHATGPT_UI.checklist[account.state] ?? CHATGPT_UI.checklist['signed-out'];
}

/**
 * The settings' ChatGPT actions: `sign-in` ("Continue with ChatGPT", or "Sign in again" once the
 * sign-in ended), `cancel` (a pending sign-in), `reconsent` ("Turn on plan usage"), `sign-out`, and
 * `different-account` (sign out, forget the registration, sign in fresh).
 */
export type ChatgptAction = 'sign-in' | 'cancel' | 'reconsent' | 'sign-out' | 'different-account';
export interface ChatgptActionButton {
  readonly action: ChatgptAction;
  readonly label: string;
  readonly primary: boolean;
}

export interface ChatgptSettingsModel {
  readonly state: ChatgptAuthState;
  /** "Signed in as …" (signed in or expired with an email), else `null`. */
  readonly account: string | null;
  readonly planUsage: ChatgptPlanUsage | null;
  /** The state's sentence (`null` when signed out: the description says what the route is). */
  readonly status: string | null;
  /** Why the last sign-in failed (fixed copy), else `null`. */
  readonly error: string | null;
  readonly actions: readonly ChatgptActionButton[];
}

const button = (action: ChatgptAction, label: string, primary = false): ChatgptActionButton => ({ action, label, primary });

/** The settings' ChatGPT section for the account as main shows it. */
export function chatgptSettingsModel(account: ChatgptAccountView): ChatgptSettingsModel {
  const error = account.error !== undefined ? (CHATGPT_SIGN_IN_ERROR_MESSAGES[account.error] ?? null) : null;
  const signedInAs = account.email !== undefined && account.email !== '' ? `${CHATGPT_UI.signedInAs} ${account.email}` : null;
  const different = button('different-account', CHATGPT_UI.useDifferentAccount);
  switch (account.state) {
    case 'pending':
      return { state: 'pending', account: null, planUsage: null, status: CHATGPT_UI.pending, error, actions: [button('cancel', CHATGPT_UI.cancel)] };
    case 'signed-in': {
      const planUsage = account.planUsage === 'on' ? 'on' : 'declined';
      return {
        state: 'signed-in',
        account: signedInAs ?? CHATGPT_UI.checklist['signed-in'],
        planUsage,
        status: planUsage === 'on' ? CHATGPT_UI.planUsageOn : CHATGPT_UI.planUsageDeclined,
        error,
        actions: [...(planUsage === 'declined' ? [button('reconsent', CHATGPT_UI.reconsentButton, true)] : []), button('sign-out', CHATGPT_UI.signOut), different],
      };
    }
    case 'expired':
      return { state: 'expired', account: signedInAs, planUsage: null, status: CHATGPT_UI.expired, error, actions: [button('sign-in', CHATGPT_UI.signInAgain, true), different] };
    default:
      // Signed out; a returning sign-in that came back as another account offers the way to switch.
      return {
        state: 'signed-out',
        account: null,
        planUsage: null,
        status: null,
        error,
        actions: [button('sign-in', CHATGPT_UI.continueButton, true), ...(account.error === 'account-mismatch' ? [different] : [])],
      };
  }
}

/** `chatgptSignIn`'s options for an action that signs in, `null` for the others. */
export function chatgptSignInOptions(action: ChatgptAction): { readonly reconsent?: true; readonly differentAccount?: true } | null {
  if (action === 'sign-in') return {};
  if (action === 'reconsent') return { reconsent: true };
  if (action === 'different-account') return { differentAccount: true };
  return null;
}

/** What the settings say after a sign-in was asked for (`null`: it started; the account's state shows the rest). */
export function chatgptSignInMessage(result: ChatgptSignInResult): string | null {
  switch (result) {
    case 'started':
      return null;
    case 'needs-gesture':
      return CHATGPT_UI.needsGesture;
    case 'no-keychain':
      return CHATGPT_UI.noKeychain;
    case 'browser-failed':
      return CHATGPT_UI.browserFailed;
    case 'not-revoked':
      // "Use a different account" stopped: ChatGPT didn't confirm the sign-out, nothing was switched.
      return CHATGPT_UI.switchNotRevoked;
    default:
      return CHATGPT_UI.signInFailed;
  }
}

export function chatgptSignOutMessage(result: ChatgptSignOutResult | 'failed'): string {
  if (result === 'signed-out') return CHATGPT_UI.signedOut;
  if (result === 'not-revoked') return CHATGPT_UI.notRevoked;
  return CHATGPT_UI.signOutFailed;
}

/**
 * Near the composer: "Using ChatGPT plan · Manage usage" while the route is selected and the plan is
 * really in use (signed in with plan usage on: never while signed out, waiting, expired, declined, or
 * before main read the stored sign-in, which it shows as signed out), and the one-time "You're using
 * your ChatGPT plan" notice with it, until "Got it".
 */
export function chatgptComposerModel(setup: Pick<AgentSetupView, 'route' | 'chatgpt'>): { readonly inUse: boolean; readonly notice: boolean } {
  const { account } = setup.chatgpt;
  const inUse = setup.route === 'chatgpt' && account.state === 'signed-in' && account.planUsage === 'on';
  return { inUse, notice: inUse && !account.acknowledged };
}

/** A plan failure's recovery: "Manage usage" (the usage page), "Turn on plan usage" (re-consent), "Sign in again", or none. */
export type ChatgptRecovery = 'manage-usage' | 'reconsent' | 'sign-in' | null;
export interface ChatgptErrorModel {
  /** A heading (the usage limit's), else `null`. */
  readonly title: string | null;
  readonly message: string;
  readonly recovery: ChatgptRecovery;
  /** The recovery's label (`null` with none). */
  readonly label: string | null;
}

/** The chat's banner for a ChatGPT plan failure: fixed copy (never the runtime's or the server's words) and its recovery. */
export function chatgptErrorModel(failure: ChatgptFailure): ChatgptErrorModel {
  const message = chatgptFailureMessage(failure);
  switch (failure.reason) {
    case 'usage-limit':
      return { title: CHATGPT_UI.usageLimitTitle, message, recovery: 'manage-usage', label: CHATGPT_UI.manageUsage };
    case 'plan-usage-off':
      return { title: null, message, recovery: 'reconsent', label: CHATGPT_UI.reconsentButton };
    case 'signed-out':
      return { title: null, message, recovery: 'sign-in', label: CHATGPT_UI.signInAgain };
    default:
      // `plan-unavailable` (retry later), `not-eligible`, `unsupported` (the message names the param).
      return { title: null, message, recovery: null, label: null };
  }
}

// ---- Chat ------------------------------------------------------------------------------------

/** The notice to show, or `null` (none, or the user dismissed that one). */
export function visibleNotice(notice: AgentNoticeView | null, dismissedSeq: number): AgentNoticeView | null {
  return notice !== null && notice.seq > dismissedSeq ? notice : null;
}

/** The chat a Stop goes to: the running one (one turn at a time, app-wide). */
export function runningChatId(state: Pick<AgentState, 'chats' | 'active'>): string | null {
  if (state.active?.running) return state.active.id;
  return state.chats.find((chat) => chat.running)?.id ?? null;
}

/** What a key in the composer does: Enter sends, Shift+Enter (or an IME composition) types. */
export function composerKey(event: { readonly key: string; readonly shiftKey: boolean; readonly isComposing?: boolean }): 'send' | null {
  return event.key === 'Enter' && !event.shiftKey && event.isComposing !== true ? 'send' : null;
}

/**
 * Whether typing just made an `@` that opens the attach menu (Phase 11 Task 9): the character before
 * the caret is `@`, at the start or after whitespace (an e-mail address's `@` does not).
 */
export function atMenuTrigger(text: string, caret: number): boolean {
  if (caret < 1 || caret > text.length || text[caret - 1] !== '@') return false;
  return caret === 1 || /\s/.test(text[caret - 2]!);
}

/** `text` with the `@` just before `caret` removed (the menu replaces it), and where the caret goes. */
export function withoutAtTrigger(text: string, caret: number): { readonly text: string; readonly caret: number } {
  if (!atMenuTrigger(text, caret)) return { text, caret };
  return { text: text.slice(0, caret - 1) + text.slice(caret), caret: caret - 1 };
}

/** A chip's or menu item's name: the tab's (untrusted) title, else its origin. */
export function attachmentName(item: { readonly title: string; readonly origin: string }): string {
  return item.title.trim() === '' ? item.origin : item.title;
}

/** Whether the composer's text can be sent now. */
export function canSend(text: string, running: boolean, sending: boolean): boolean {
  return !running && !sending && text.trim() !== '';
}

/** How close to the bottom (px) still counts as following the stream. */
export const FOLLOW_THRESHOLD_PX = 24;

/** Whether a scroller is at (or near) its bottom: new text keeps it there, else the user's place holds. */
export function isAtBottom(metrics: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= FOLLOW_THRESHOLD_PX;
}

export interface ChatListItem {
  readonly id: string;
  readonly title: string;
  readonly selected: boolean;
  readonly running: boolean;
  /** Phase 11 Task 8: archived (the list offers Unarchive), and a search hit's snippet. */
  readonly archived: boolean;
  readonly updatedAt: number;
  readonly match?: ChatSearchMatch;
}

export function chatListItems(chats: readonly AgentChatSummary[], activeId: string | null): readonly ChatListItem[] {
  return chats.map((chat) => ({
    id: chat.id,
    title: chat.title.trim() === '' ? 'Untitled chat' : chat.title,
    selected: chat.id === activeId,
    running: chat.running,
    archived: chat.archived === true,
    updatedAt: chat.updatedAt,
    ...(chat.match !== undefined ? { match: chat.match } : {}),
  }));
}

/** Local midnight at the start of the day `days` before `now`'s. */
function dayStart(now: number, days: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime();
}

/** Share the list's local time and date formats for one render. Recheck
 * the local day, year and time zone the next time the list is drawn. */
export function chatTimeFormatter(now: number): (updatedAt: number) => string {
  const yesterday = dayStart(now, 1);
  const year = new Date(now).getFullYear();
  let time: Intl.DateTimeFormat | undefined;
  let shortDate: Intl.DateTimeFormat | undefined;
  let fullDate: Intl.DateTimeFormat | undefined;
  return (updatedAt) => {
    const date = new Date(updatedAt);
    if (updatedAt <= 0 || !Number.isFinite(date.getTime())) return '';
    if (updatedAt >= yesterday) {
      time ??= new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
      return time.format(date);
    }
    if (date.getFullYear() === year) {
      shortDate ??= new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
      return shortDate.format(date);
    }
    fullDate ??= new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    return fullDate.format(date);
  };
}

export interface ChatDayGroup<T = ChatListItem> {
  readonly label: (typeof AGENT_CHAT_DAYS)[number];
  readonly items: readonly T[];
}

/** The list under Today, Yesterday and Earlier (local days), each in the list's own order; an empty day is left out. */
export function chatDayGroups<T extends { readonly updatedAt: number }>(items: readonly T[], now: number): readonly ChatDayGroup<T>[] {
  const today = dayStart(now, 0);
  const yesterday = dayStart(now, 1);
  const dayOf = (at: number) => (at >= today ? 0 : at >= yesterday ? 1 : 2);
  return AGENT_CHAT_DAYS.map((label, day) => ({ label, items: items.filter((item) => dayOf(item.updatedAt) === day) })).filter((group) => group.items.length > 0);
}

/** The chats one view of the list shows (Phase 11 Task 8): the archived ones under `archived`, the rest under `active`. */
export function chatsInView(chats: readonly AgentChatSummary[], filter: ChatListFilter): readonly AgentChatSummary[] {
  return chats.filter((chat) => (chat.archived === true) === (filter === 'archived'));
}

/** A search hit's snippet in three parts, the match in the middle (offsets kept inside the snippet). */
export function snippetParts(match: ChatSearchMatch): { readonly before: string; readonly hit: string; readonly after: string } {
  const start = Math.min(Math.max(0, match.start), match.snippet.length);
  const end = Math.min(match.snippet.length, start + Math.max(0, match.length));
  return { before: match.snippet.slice(0, start), hit: match.snippet.slice(start, end), after: match.snippet.slice(end) };
}

/** The panel header's title in the chat view: the selected chat's title, or "New chat". */
export function chatHeading(active: AgentActiveChatView | null): string {
  return active === null || active.title.trim() === '' ? 'New chat' : active.title;
}

/** The chrome row's agent toggle's badge while the panel is collapsed: an approval waiting (most urgent), a turn running, or nothing. */
export function toggleBadge(state: Pick<AgentState, 'approval' | 'running'> | null): 'approval' | 'running' | null {
  if (state === null) return null;
  if (state.approval !== null) return 'approval';
  return state.running ? 'running' : null;
}

// ---- The empty chat and a finished reply (docs/plans/surface-polish.md, PR 11) ----------------

/** The empty chat's card: the ready audit's score, and its worst findings to ask about. */
export interface EmptyAuditModel {
  readonly score: number;
  readonly band: string;
  readonly tone: 'good' | 'fair' | 'poor';
  /** The page's (untrusted) title, else its address. */
  readonly title: string;
  readonly summary: string;
  readonly findings: readonly { readonly ruleId: string; readonly title: string; readonly severity: SeoSeverity; readonly detail: string }[];
}

const SEVERITY_WORDS: Readonly<Record<SeoSeverity, string>> = { error: 'Error', warning: 'Warning', info: 'Notice' };

export function emptyAuditModel(audit: SeoAudit): EmptyAuditModel {
  const toFix = findingsToFix(audit.counts);
  const title = audit.page.title?.text.trim() ?? '';
  const worst = SEO_SEVERITIES.filter((severity) => severity !== 'info').flatMap((severity) => audit.findings.filter((finding) => finding.severity === severity));
  return {
    score: audit.score,
    band: audit.indexable ? (SCORE_BANDS.find((band) => band.id === audit.band)?.label ?? '') : NOT_INDEXABLE_LABEL,
    tone: audit.indexable ? audit.band : 'poor',
    title: title === '' ? audit.page.url : title,
    summary: `${AGENT_EMPTY_AUDIT_WORDS.score} · ${toFix > 0 ? `${toFix} ${AGENT_EMPTY_AUDIT_WORDS.toFix}` : AGENT_EMPTY_AUDIT_WORDS.nothingToFix}`,
    findings: worst.slice(0, AGENT_EMPTY_FINDINGS).map((finding) => ({ ruleId: finding.ruleId, title: finding.title, severity: finding.severity, detail: `${SEVERITY_WORDS[finding.severity]} · ${SEO_CATEGORY_LABELS[finding.category]}` })),
  };
}

type AssistantMessage = Extract<AgentMessageView, { kind: 'assistant' }>;
export type ChatRow = { readonly kind: 'user'; readonly index: number; readonly message: Extract<AgentMessageView, { kind: 'user' }> } | ReplyTurn;
/** One reply: the assistant messages between two of the user's, in order. */
export interface ReplyTurn {
  readonly kind: 'reply';
  /** Its first message's place in the chat. */
  readonly index: number;
  readonly messages: readonly AssistantMessage[];
}

export function chatRows(messages: readonly AgentMessageView[]): readonly ChatRow[] {
  const rows: (ChatRow & { messages?: AssistantMessage[] })[] = [];
  messages.forEach((message, index) => {
    const last = rows.at(-1);
    if (message.kind === 'user') rows.push({ kind: 'user', index, message });
    else if (last?.kind === 'reply') last.messages!.push(message);
    else rows.push({ kind: 'reply', index, messages: [message] });
  });
  return rows;
}

/** Text that opens a Markdown block or a table: never a heading. */
const BLOCK_START = /^(?:#|>|[-*+]\s|\d+[.)]\s|\||`{3}|~{3}|<|\[\^)/;

/**
 * The closing sentence that leads a reply whose turn finished (`finished`, main's word: never one that was stopped,
 * failed or was cut off): its last message, when that is one short line written after
 * the reply drew a card (what the card means). Any other reply keeps its words where they were written.
 */
export function closingLead(messages: readonly AssistantMessage[]): AssistantMessage | null {
  const last = messages.at(-1);
  if (last === undefined || last.streaming || last.finished !== true || last.tools.length > 0) return null;
  if (!messages.slice(0, -1).some((message) => message.tools.some((card) => card.surface !== undefined && card.status === 'done'))) return null;
  const text = last.text.trim();
  return text !== '' && text.length <= AGENT_LEAD_MAX_CHARS && !/[\r\n]/.test(text) && !BLOCK_START.test(text) ? last : null;
}

/** The steps a finished reply took, on one line; `attention` when one failed, was not run or is untrusted (the line then stays open). */
export function stepsLine(cards: readonly AgentToolCardView[]): { readonly text: string; readonly attention: boolean } | null {
  if (cards.length === 0) return null;
  return {
    text: `${cards.length} step${cards.length === 1 ? '' : 's'}: ${cards.map(traceTitle).join(', ')}`,
    attention: cards.some((card) => card.status !== 'done' || isMcpToolName(card.toolName)),
  };
}

// ---- Agent settings' first page --------------------------------------------------------------

export interface RouteStepModel {
  readonly label: string;
  /** What the route still needs, or that it is ready. */
  readonly state: string;
  readonly ok: boolean;
  /** The page that fixes it and what the button says; `null` when nothing is missing. */
  readonly action: { readonly page: 'keys' | 'route'; readonly label: string } | null;
  /** The keychain's sentence, when no key or sign-in can be stored; `null` otherwise and for a local program. */
  readonly keychain: string | null;
}

/** What the button says for each reason a ChatGPT plan isn't ready; `null` when only waiting helps. */
const CHATGPT_STEP_ACTIONS: Readonly<Record<ChatgptSetupReason, string | null>> = {
  'signed-out': AGENT_SETTINGS_WORDS.signIn,
  pending: null,
  expired: CHATGPT_UI.signInAgain,
  'plan-usage-off': CHATGPT_UI.reconsentButton,
  'no-models': null,
  'choose-model': AGENT_SETTINGS_WORDS.chooseModel,
};

export function routeStep(setup: AgentSetupView): RouteStepModel {
  const label = AGENT_ROUTE_SHORT_LABELS[setup.route] ?? routeLabel(setup.route);
  if (isCliRoute(setup.route)) {
    return { label, state: cliProgramLine(setup.route, setup.ready), ok: setup.ready, action: setup.ready ? null : { page: 'route', label: AGENT_SETTINGS_WORDS.setUp }, keychain: null };
  }
  const keychain = setup.protection === 'os' ? null : protectionMessage(setup);
  const slot = slotForRoute(setup.route);
  if (slot === null) {
    const reason = setup.ready ? null : chatgptSetupReason(setup.chatgpt.account, setup.chatgpt.models);
    const action = reason === null ? null : CHATGPT_STEP_ACTIONS[reason];
    return { label, state: reason === 'no-models' ? CHATGPT_UI.noModels : chatgptChecklistValue(setup.chatgpt.account), ok: setup.ready, action: action === null ? null : { page: 'route', label: action }, keychain };
  }
  const saved = setup.keys[slot] === true;
  // A key can also come from outside the stored slots: `ready` is main's word that the route works.
  const ok = saved || setup.ready;
  return { label, state: saved ? AGENT_SETTINGS_WORDS.keySaved : ok ? AGENT_SETTINGS_WORDS.ready : AGENT_SETTINGS_WORDS.noKey, ok, action: ok ? null : { page: 'keys', label: AGENT_SETTINGS_WORDS.addKey }, keychain };
}

/** The model step's second line: who makes it and the reasoning level in effect. */
export function modelStepText(setup: AgentSetupView): string {
  const reasoning = reasoningSelect(setup);
  const level = reasoning.value === 'auto' ? 'Auto' : reasoningLabel(reasoning.value, setup.modelId);
  const provider = modelProvider(setup.modelId);
  return `${provider === null ? '' : `${AGENT_MODEL_PROVIDER_LABELS[provider]} · `}${AGENT_SETTINGS_WORDS.reasoning}: ${level}`;
}

/** The settings rows' current values. */
export const countOrNone = (count: number): string => (count === 0 ? AGENT_SETTINGS_WORDS.none : String(count));
export const keysValue = (setup: Pick<AgentSetupView, 'keys'>): string => `${CREDENTIAL_SLOTS.filter((slot) => setup.keys[slot] === true).length} of ${CREDENTIAL_SLOTS.length} set`;
export const processValue = (setup: Pick<AgentSetupView, 'runtime'>): string => (setup.runtime.status === 'stopped' && setup.runtime.lastFailure === null ? AGENT_SETTINGS_WORDS.idleProcess : runtimeLine(setup.runtime));

// ---- Skills (Task 7) -------------------------------------------------------------------------

/** What a skill input field holds, by slot (the composer's fields). */
export type SkillFieldValues = { readonly [S in SkillInputSlot]?: string };

/** A skill's name as the picker and the palette show it: the user's own marked "Your skill". */
export function skillDisplayName(skill: Pick<AgentSkillView, 'name' | 'builtin'>): string {
  return skill.builtin ? skill.name : `${skill.name} (${SKILL_USER_MARK})`;
}

/** One picker group: a heading (`null` for the leading, unlabelled choice) and its options. */
export interface SkillOptionGroup {
  readonly label: string | null;
  readonly options: readonly { readonly value: string; readonly label: string }[];
}

/**
 * The picker's choices (Phase 8 Task 4): "no skill" (a typed message) on its own, then one group per
 * category that has a skill, in `SKILL_CATEGORIES` order, then the user's own skills under "Your
 * skills". Within a group, main's order; a group with no skill is not shown.
 */
export function skillOptionGroups(skills: readonly AgentSkillView[]): readonly SkillOptionGroup[] {
  const groups: SkillOptionGroup[] = [{ label: null, options: [{ value: '', label: 'Write a message' }] }];
  const headings: readonly (readonly [AgentSkillView['category'], string])[] = [...SKILL_CATEGORIES.map((category) => [category, SKILL_CATEGORY_LABELS[category]] as const), ['yours', SKILL_USER_GROUP_LABEL]];
  for (const [category, label] of headings) {
    const members = skills.filter((skill) => skill.category === category);
    if (members.length > 0) groups.push({ label, options: members.map((skill) => ({ value: skill.id, label: skillDisplayName(skill) })) });
  }
  return groups;
}

const UNSAFE_ALL = new RegExp(UNSAFE_INPUT_CHARS.source, 'gu');

/** `text` cut at `max` UTF-16 units, never between a surrogate pair. */
function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** The skills the user has switched on (Phase 8 Task 5): all the picker, the palette and a run may use, in main's order. */
export function enabledSkills<T extends Pick<AgentSkillView, 'enabled'>>(skills: readonly T[]): T[] {
  return skills.filter((skill) => skill.enabled);
}

/**
 * The skills the composer's picker offers: the enabled ones that match the search (`filterSkills`),
 * in main's order. The skill already picked stays offered while the search moves on, so the picker
 * keeps showing it; a switched-off one never does.
 */
export function pickerSkills(skills: readonly AgentSkillView[], query: string, pickedId: string): AgentSkillView[] {
  const enabled = enabledSkills(skills);
  const matching = new Set(filterSkills(enabled, query).map((skill) => skill.id));
  return enabled.filter((skill) => matching.has(skill.id) || skill.id === pickedId);
}

/** The skill picked (`''`: none), or `null` when main no longer lists it. */
export function pickedSkill(skills: readonly AgentSkillView[], id: string): AgentSkillView | null {
  return id === '' ? null : (skills.find((skill) => skill.id === id) ?? null);
}

/**
 * The `agent.send` request for running `skill` with the composer's fields: only the slots the skill
 * declares, each trimmed and cut to its cap (`SKILL_SLOT_MAX_CHARS`); a blank field is left out. `page`
 * is the one it runs on (`skillPage`), for main to compare.
 */
export function skillRequest(skill: AgentSkillView, values: SkillFieldValues, page: PageRef | null): AgentSkillRequest {
  const request: { skillId: string; page: PageRef | null; userNote?: string; targetQuery?: string } = { skillId: skill.id, page };
  for (const input of skill.inputs) {
    // Invisible characters (an emoji's joiner, a soft hyphen) are dropped here too; main cleans again.
    const value = (values[input.slot] ?? '').replace(UNSAFE_ALL, '').trim();
    if (value !== '') request[input.slot] = cutText(value, SKILL_SLOT_MAX_CHARS[input.slot]);
  }
  return request;
}

/** The label a user message carries in the chat: the skill it ran, or `null` for a typed message. */
export function userMessageSkillLabel(message: AgentMessageView): string | null {
  return message.kind === 'user' && message.skill !== undefined ? `Skill: ${message.skill.name}` : null;
}

// ---- Grants page, chat data and skills editor (Task 9; `agent-data.spec.ts`) ----------------

export interface GrantItem {
  readonly key: string;
  readonly tool: string;
  readonly label: string;
  readonly origin: string;
  /** When it was given, as a short local date and time. */
  readonly since: string;
}

/** A local date and time, short (`28 Oct 2026, 14:05`), or `''` for a time that isn't one. */
export function formatWhen(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try {
    return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return new Date(ms).toISOString();
  }
}

/** The grants page's rows, oldest first (main's order). */
export function grantItems(grants: readonly AgentGrantView[]): readonly GrantItem[] {
  return grants.map((grant) => ({ key: `${grant.tool}\n${grant.origin}`, tool: grant.tool, label: grant.label, origin: grant.origin, since: formatWhen(grant.createdAt) }));
}

/** One site's grants together: its address once, each permission with its own time. */
export interface GrantSite {
  readonly origin: string;
  readonly items: readonly GrantItem[];
  /** The time they share, said once beside the address; `null` when they differ (each row then says its own). */
  readonly since: string | null;
}

export function grantSites(items: readonly GrantItem[]): readonly GrantSite[] {
  const byOrigin = new Map<string, GrantItem[]>();
  for (const item of items) byOrigin.set(item.origin, [...(byOrigin.get(item.origin) ?? []), item]);
  return [...byOrigin].map(([origin, members]) => ({ origin, items: members, since: members[0]!.since !== '' && members.every((item) => item.since === members[0]!.since) ? members[0]!.since : null }));
}

export function retentionOptions(): readonly { readonly value: ChatRetention; readonly label: string }[] {
  return CHAT_RETENTIONS.map((value) => ({ value, label: CHAT_RETENTION_LABELS[value] }));
}

export const retentionHint = (retention: ChatRetention): string => CHAT_RETENTION_HINTS[retention] ?? CHAT_RETENTION_HINTS[DEFAULT_CHAT_RETENTION];
export const exportMessage = (result: ChatExportResult): string => CHAT_EXPORT_MESSAGES[result] ?? CHAT_EXPORT_MESSAGES.failed;

export function deleteAllChatsMessage(result: AgentDeleteAllChatsResult): string | null {
  if (result === 'deleted') return 'Every chat was deleted.';
  if (result === 'failed') return 'Some saved chats could not be deleted. Try again.';
  return null;
}

/** What the skills list shows for each skill: built-ins read-only (duplicate to edit), the user's editable. */
export interface SkillListItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly builtin: boolean;
  readonly badge: string;
  /** The switch's position (Phase 8 Task 5). */
  readonly enabled: boolean;
}

export function skillListItems(skills: readonly AgentSkillView[]): readonly SkillListItem[] {
  return skills.map((skill) => ({ id: skill.id, name: skill.name, description: skill.description, builtin: skill.builtin, badge: skill.builtin ? SKILL_BUILTIN_LABEL : SKILL_USER_LABEL, enabled: skill.enabled }));
}

export interface SkillJobGroup {
  readonly label: string;
  readonly items: readonly SkillListItem[];
  readonly on: number;
}

/** The library's rows by job (`AGENT_SKILL_JOBS`, in its order), the user's own last; a group with none is left out. */
export function skillJobGroups(skills: readonly AgentSkillView[]): readonly SkillJobGroup[] {
  const items = skillListItems(skills);
  const listed = new Set<string>(AGENT_SKILL_JOBS.flatMap((job) => job.skills));
  const groups = [
    ...AGENT_SKILL_JOBS.map((job) => ({ label: job.label as string, items: job.skills.flatMap((id) => items.filter((item) => item.builtin && item.id === id)) })),
    { label: AGENT_SKILL_OTHER_JOB as string, items: items.filter((item) => item.builtin && !listed.has(item.id)) },
    { label: SKILL_USER_GROUP_LABEL as string, items: items.filter((item) => !item.builtin) },
  ];
  return groups.filter((group) => group.items.length > 0).map((group) => ({ ...group, on: group.items.filter((item) => item.enabled).length }));
}

/** The editor's working copy (`AgentSkillDraft`, mutable by replacing it). */
export interface SkillEditorDraft {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly allowedTools: readonly string[];
  readonly instructions: string;
  readonly inputs: readonly { readonly slot: SkillInputSlot; readonly label: string; readonly placeholder: string }[];
}

export function emptySkillDraft(): SkillEditorDraft {
  return { id: '', name: '', description: '', allowedTools: ['page_audit', 'page_data', 'page_text'], instructions: 'Review the page at {{pageUrl}} (titled {{pageTitle}}).\n', inputs: [] };
}

export function draftFromDetail(detail: AgentSkillDetail): SkillEditorDraft {
  return {
    id: detail.id,
    name: detail.name,
    description: detail.description,
    allowedTools: [...detail.allowedTools],
    instructions: detail.instructions,
    inputs: detail.inputs.map((input) => ({ slot: input.slot, label: input.label, placeholder: input.placeholder ?? '' })),
  };
}

/** The draft as `agent.saveSkill` takes it (tools in catalogue order; blank placeholders left out). */
export function draftToSkill(draft: SkillEditorDraft): AgentSkillDraft {
  const chosen = new Set(draft.allowedTools);
  return {
    id: draft.id.trim(),
    name: draft.name,
    description: draft.description,
    allowedTools: [...AGENT_TOOL_NAMES.filter((name) => chosen.has(name)), ...draft.allowedTools.filter((name) => !(AGENT_TOOL_NAMES as readonly string[]).includes(name))],
    instructions: draft.instructions,
    inputs: draft.inputs.map((input) => ({ slot: input.slot, label: input.label, ...(input.placeholder.trim() !== '' ? { placeholder: input.placeholder } : {}) })),
  };
}

export const SKILL_RISK_LABELS: Readonly<Record<AgentToolRisk, string>> = {
  read: 'Reads only',
  act: 'Acts: asks first unless you allowed the site',
  execute: 'Runs code: asks every time',
  external: 'Untrusted: asks every time',
};

/** The editor's tool checkboxes: frost's catalogue in order, each with its risk said plainly. */
export function toolChoices(): readonly { readonly name: AgentToolName; readonly label: string; readonly risk: AgentToolRisk; readonly riskLabel: string }[] {
  return AGENT_TOOL_NAMES.map((name) => ({ name, label: AGENT_TOOLS[name].label, risk: AGENT_TOOLS[name].risk, riskLabel: SKILL_RISK_LABELS[AGENT_TOOLS[name].risk] }));
}

export function toggleTool(draft: SkillEditorDraft, name: string, on: boolean): SkillEditorDraft {
  const rest = draft.allowedTools.filter((tool) => tool !== name);
  return { ...draft, allowedTools: on ? [...rest, name] : rest };
}

/** What each `{{slot}}` holds, for the editor's list of allowed placeholders. */
export const SKILL_SLOT_HELP: Readonly<Record<SkillSlotName, string>> = {
  pageUrl: "The tab's page address (filled by frost)",
  pageTitle: "The tab's page title (filled by frost)",
  targetQuery: 'A search query the user types (an input)',
  userNote: 'A note the user types (an input)',
};

export function slotHelp(): readonly { readonly slot: SkillSlotName; readonly placeholder: string; readonly help: string; readonly input: boolean }[] {
  return SKILL_SLOT_NAMES.map((slot) => ({ slot, placeholder: `{{${slot}}}`, help: SKILL_SLOT_HELP[slot], input: (SKILL_INPUT_SLOTS as readonly string[]).includes(slot) }));
}

/** The slots the instructions use, or `null` when a placeholder isn't allowed (main says so too). */
export const draftSlots = (draft: Pick<SkillEditorDraft, 'instructions'>): readonly SkillSlotName[] | null => templateSlots(draft.instructions);

/** Turns asking the user for `slot` on (with a default label) or off. */
export function toggleInput(draft: SkillEditorDraft, slot: SkillInputSlot, on: boolean): SkillEditorDraft {
  const rest = draft.inputs.filter((input) => input.slot !== slot);
  if (!on) return { ...draft, inputs: rest };
  const label = slot === 'targetQuery' ? 'Target query (optional)' : 'Note (optional)';
  return { ...draft, inputs: SKILL_INPUT_SLOTS.flatMap((name) => (name === slot ? [{ slot, label, placeholder: '' }] : rest.filter((input) => input.slot === name))) };
}

export function setInputField(draft: SkillEditorDraft, slot: SkillInputSlot, field: 'label' | 'placeholder', value: string): SkillEditorDraft {
  return { ...draft, inputs: draft.inputs.map((input) => (input.slot === slot ? { ...input, [field]: value } : input)) };
}

/** Main's inline errors by field (the first per field). */
export function fieldErrors(result: AgentSaveSkillResult | null): Partial<Record<SkillEditorField, string>> {
  if (result === null || result.result !== 'invalid') return {};
  const out: Partial<Record<SkillEditorField, string>> = {};
  for (const error of result.errors) out[error.field] ??= error.message;
  return out;
}

/** What the editor says after Save (or Duplicate), `null` for nothing. */
export function saveSkillMessage(result: AgentSaveSkillResult | null): string | null {
  if (result === null) return null;
  return AGENT_SAVE_SKILL_MESSAGES[result.result] ?? AGENT_SAVE_SKILL_MESSAGES.failed;
}

/**
 * What the skills editor warns about a draft (it still saves): a name a built-in skill already has
 * (`builtinNames`, compared case- and space-insensitively), and acting tools (`SKILL_ACTING_TOOLS`).
 */
export function skillDraftWarnings(draft: Pick<SkillEditorDraft, 'name' | 'allowedTools'>, builtinNames: readonly string[]): readonly string[] {
  const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
  const warnings: string[] = [];
  if (draft.name.trim() !== '' && builtinNames.some((name) => key(name) === key(draft.name))) warnings.push(SKILL_WARNINGS.builtinName);
  if (draft.allowedTools.some((tool) => (SKILL_ACTING_TOOLS as readonly string[]).includes(tool))) warnings.push(SKILL_WARNINGS.actingTools);
  return warnings;
}

/**
 * The chat a palette "Run skill" runs in: the chat on screen when it works on the active tab, else
 * `null` (a new chat, which main binds to the active tab), so a skill never runs on a tab the user
 * isn't looking at.
 */
export function skillRunChatId(active: Pick<AgentActiveChatView, 'id' | 'tabId'> | null, activeTabId: number | null): string | null {
  return active !== null && activeTabId !== null && active.tabId === activeTabId ? active.id : null;
}

/**
 * The page a skill run in chat `active` is about: the page of the tab that chat works on, or of the
 * active tab for a new or restored chat; `null` when that tab is closed. Main refuses the run when that
 * tab shows another page by then (`page-ref.spec.ts`).
 */
export function skillPage(active: Pick<AgentActiveChatView, 'tabId'> | null, tabs: readonly TabState[], activeTabId: number | null): PageRef | null {
  const tab = tabs.find((t) => t.id === (active?.tabId ?? activeTabId));
  return tab === undefined ? null : pageRefOf(tab);
}

/** The tab of `skillPage`: its title, and whether it is another tab than the one on screen (the chat stays on its own). */
export function skillTab(active: Pick<AgentActiveChatView, 'tabId'> | null, tabs: readonly TabState[], activeTabId: number | null): { readonly elsewhere: boolean; readonly title: string } {
  const id = active?.tabId ?? activeTabId;
  return { elsewhere: id !== activeTabId, title: tabs.find((t) => t.id === id)?.title ?? '' };
}

// ---- MCP servers (Task 10, `agent-mcp.spec.ts`) ----------------------------------------------

export interface McpServerItem {
  readonly id: string;
  readonly name: string;
  readonly transport: AgentMcpServerView['transport'];
  readonly transportLabel: string;
  readonly target: string;
  readonly enabled: boolean;
  readonly status: AgentMcpServerView['status'];
  readonly statusLabel: string;
  readonly tone: ToolTone;
  /** The sandbox sentence (main's, `mcpSandboxSentence`). */
  readonly sandboxNote: string;
  /** Whether it runs with no sandbox at all (the sentence says so plainly). */
  readonly unsandboxed: boolean;
  readonly toolsText: string;
  readonly error: string | null;
  readonly canStart: boolean;
  readonly canStop: boolean;
  readonly hasToken: boolean;
  readonly envNames: readonly string[];
}

const MCP_TONES: Readonly<Record<AgentMcpServerView['status'], ToolTone>> = { stopped: 'pending', starting: 'running', ready: 'ok', failed: 'failed' };

export function mcpServerItems(view: AgentMcpView | null | undefined): readonly McpServerItem[] {
  return (view?.servers ?? []).map((server) => ({
    id: server.id,
    name: server.name,
    transport: server.transport,
    transportLabel: server.transport === 'http' ? 'HTTP server' : 'Command',
    target: server.target,
    enabled: server.enabled,
    status: server.status,
    statusLabel: MCP_STATUS_LABELS[server.status] ?? MCP_STATUS_LABELS.failed,
    tone: MCP_TONES[server.status] ?? 'failed',
    sandboxNote: server.sandboxNote,
    unsandboxed: server.transport === 'stdio' && server.sandbox === 'none',
    toolsText: server.status === 'ready' ? `${server.toolCount} tool${server.toolCount === 1 ? '' : 's'}` : '',
    error: server.lastError,
    canStart: view?.available === true && server.enabled && (server.status === 'stopped' || server.status === 'failed'),
    canStop: server.status === 'starting' || server.status === 'ready',
    hasToken: server.hasToken,
    envNames: server.envNames,
  }));
}

/** The add-server form, as typed (one argument and one folder per line; environment rows). */
export interface McpServerDraft {
  readonly name: string;
  readonly transport: 'http' | 'stdio';
  readonly url: string;
  readonly command: string;
  readonly args: string;
  readonly readPaths: string;
  readonly allowNetwork: boolean;
  readonly env: readonly { readonly name: string; readonly value: string }[];
}

export function emptyMcpDraft(): McpServerDraft {
  return { name: '', transport: 'stdio', url: '', command: '', args: '', readPaths: '', allowNetwork: false, env: [] };
}

const lines = (text: string) =>
  text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

/**
 * The draft as `agent.saveMcpServer`'s input: arguments one per line exactly as typed (no shell
 * splitting or quoting: each line is one argument), blank lines dropped; environment rows with a
 * name, their value sent only when typed. `null` when a required field is empty.
 */
export function mcpDraftToInput(draft: McpServerDraft): AgentSaveMcpServerRequest | null {
  const name = draft.name.trim();
  if (name === '') return null;
  if (draft.transport === 'http') {
    const url = draft.url.trim();
    return url === '' ? null : { name, transport: 'http', url };
  }
  const command = draft.command.trim();
  if (command === '') return null;
  const args = draft.args.split(/\r\n|\r|\n/).filter((line) => line !== '');
  const env = draft.env.filter((item) => item.name.trim() !== '').map((item) => ({ name: item.name.trim(), ...(item.value !== '' ? { value: item.value } : {}) }));
  return { name, transport: 'stdio', command, args, readPaths: lines(draft.readPaths), allowNetwork: draft.allowNetwork, env };
}

/** What `agent.saveMcpServer` sends (the router's input shape; the renderer stays Zod-free). */
export type AgentSaveMcpServerRequest =
  | { readonly name: string; readonly transport: 'http'; readonly url: string; readonly id?: string }
  | {
      readonly name: string;
      readonly transport: 'stdio';
      readonly command: string;
      readonly args: readonly string[];
      readonly readPaths: readonly string[];
      readonly allowNetwork: boolean;
      readonly env: readonly { readonly name: string; readonly value?: string }[];
      readonly id?: string;
    };

export const mcpSaveMessage = (result: McpSaveResult): string => MCP_SAVE_MESSAGES[result] ?? MCP_SAVE_MESSAGES.failed;
export const mcpStartMessage = (result: McpStartResult): string | null => (Object.hasOwn(MCP_START_MESSAGES, result) ? MCP_START_MESSAGES[result] : null);
export const mcpTokenMessage = (result: McpTokenResult): string => MCP_TOKEN_MESSAGES[result] ?? MCP_TOKEN_MESSAGES.failed;
export { MCP_SETTINGS_WORDS, MCP_UNTRUSTED_LABEL };
