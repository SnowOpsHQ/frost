/**
 * The agent panel in the chrome (Phase 5 Task 6b; acceptance `agent-panel.feature.md`): its layout,
 * its words and the answers it shows. Plain values with no Zod and no imports beyond the Zod-free
 * agent specs, so the chrome renderer imports them as they are (strict Trusted Types).
 *
 * The panel renders main's `AgentState` (`agent-session.spec.ts`) and sends intents over the
 * sender-guarded `agent.*` procedures. It never holds a stored key: the key field is a password
 * input that is emptied once Save has been answered, and the panel says only whether a key is set.
 */
import { CHATGPT_UI } from './agent-chatgpt.spec';
import type { CredentialSlot, KeyProtection } from './agent-proxy.spec';
import type { ReasoningEffort } from './agent-reasoning.spec';
import type { AgentAnswerResult, AgentAttachmentState, AgentAttachResult, AgentSetKeyResult, AgentToolCardView } from './agent-session.spec';
import type { AgentToolName, CliRoute, ModelId, ModelProvider, ModelRoute } from './agent-tools.spec';

// ---- Layout ----------------------------------------------------------------------------------

/**
 * The workspace row, left to right: the SEO sidebar (its rail at the window's edge, then its panel),
 * the page sheet, the agent panel; floating sheets `WORKSPACE_GAP` apart (`workspace-layout.spec.ts`). Both panels may be open at once; each gives way (shrinks)
 * before the page sheet goes under `PAGE_MIN_WIDTH` (`seo-sidebar.spec.ts`: the sheet's outer width;
 * the page area inside it, and so the view, is 312px there), and the page area shrinks to make room,
 * so main lays the tab's view out clear of both.
 *
 * Collapsed, the agent panel takes no room in the row (no rail, no gap: the page sheet reaches the
 * workspace's right inset); its toggle is a chrome-row tool (`agent-toggle` in `CHROME_ROW`,
 * `tabs.spec.ts`, at the right of the Chrome Row). Open, it is `AGENT_PANEL_WIDTH` wide with a collapse button in its header.
 */
export const AGENT_PANEL_WIDTH = 380;

/** Legacy key. The Workspace ignores it on every launch. */
export const AGENT_PANEL_STORAGE_KEY = 'frost.agent-panel.open' as const;

/**
 * Phase 11 Task 10 (Decision 12): the open panel's width is the user's, dragged or stepped from the
 * keyboard on the separator at its edge next to the page (`role="separator"`, as the SEO sidebar's:
 * `SIDEBAR_PANEL_WIDTH_RANGE` in `seo-sidebar.spec.ts`). The separator moves with the arrow keys
 * (`keyboardStep`; Left / Up widen this panel, since it grows towards the page on its left; Right /
 * Down narrow it; Home / End the smallest / largest width). `AGENT_PANEL_WIDTH` is the default. The
 * width is clamped to the range and so the page sheet keeps `PAGE_MIN_WIDTH`, and is kept in the chrome's
 * `localStorage` under `AGENT_PANEL_WIDTH_STORAGE_KEY` (decimal CSS px).
 *
 * **Shrink order** in a window too narrow for the chosen widths and the page's minimum: this panel
 * gives way first, down to its `min`; then the SEO sidebar's panel down to its `min`; then both
 * narrow as before (their content clipped, the page sheet at `PAGE_MIN_WIDTH`). Stored widths are not changed.
 */
export const AGENT_PANEL_WIDTH_RANGE = { min: 320, max: 640, keyboardStep: 24 } as const;
export const AGENT_PANEL_WIDTH_STORAGE_KEY = 'frost.agent-panel.width' as const;
/** The separator's accessible name. */
export const AGENT_PANEL_RESIZE_LABEL = 'Resize the AI agent panel' as const;

/** The palette's actions (`command-palette.spec.ts`, Registration API). */
export const AGENT_PALETTE_TOGGLE_ID = 'agent.toggle' as const;
export const AGENT_PALETTE_SETTINGS_ID = 'agent.settings' as const;
export const AGENT_PALETTE_NEW_CHAT_ID = 'agent.new-chat' as const;
/** "Run skill: {name}" (Task 7): this prefix and the skill's id (`SKILL_ID_PATTERN`, so a valid palette id). */
export const AGENT_PALETTE_SKILL_ID_PREFIX = 'agent.skill.' as const;

// ---- Words -----------------------------------------------------------------------------------

export const AGENT_PANEL_TITLE = 'AI agent';

export const AGENT_ROUTE_LABELS: Readonly<Record<ModelRoute, string>> = {
  gateway: 'AI Gateway key (Vercel)',
  'byok-anthropic': 'Your own Anthropic key',
  'byok-openai': 'Your own OpenAI key',
  chatgpt: CHATGPT_UI.routeLabel,
  // Installed CLIs (`agent-cli-panel.feature.md`): each named by its program.
  'claude-code': 'Claude Code',
  antigravity: 'Antigravity',
  pi: 'Pi',
};

/** Agent Settings and the Agent Composer (`agent-model-logos.feature.md`). */
export const AGENT_ROUTE_LOGOS = {
  gateway: 'vercel',
  'byok-anthropic': 'anthropic',
  'byok-openai': 'openai',
  chatgpt: 'openai',
  'claude-code': 'claude',
  antigravity: 'antigravity',
  pi: 'pi',
} as const satisfies Readonly<Record<ModelRoute, string>>;

export const AGENT_MODEL_LOGOS = {
  anthropic: 'anthropic',
  openai: 'openai',
  google: 'google',
  spacexai: 'xai',
  chatgpt: 'openai',
  'claude-code': 'anthropic',
  antigravity: 'google',
  pi: 'pi',
} as const satisfies Readonly<Record<ModelProvider | CliRoute | 'chatgpt', string>>;

export type AgentLogoName = (typeof AGENT_ROUTE_LOGOS)[ModelRoute] | (typeof AGENT_MODEL_LOGOS)[keyof typeof AGENT_MODEL_LOGOS];

/** The complete set of local SVG files agent.css can reference from @lobehub/icons-static-svg. */
export const AGENT_LOGO_FILES = {
  anthropic: 'anthropic.svg',
  antigravity: 'antigravity-color.svg',
  claude: 'claude-color.svg',
  google: 'google-color.svg',
  openai: 'openai.svg',
  pi: 'pi.svg',
  vercel: 'vercel.svg',
  xai: 'xai.svg',
} as const satisfies Readonly<Record<AgentLogoName, string>>;

/**
 * The route select's two groups (`agent-cli-panel.feature.md`, cli-route-options): the routes frost
 * reaches over HTTP with a key or the ChatGPT plan (`HTTP_MODEL_ROUTES`), then the installed programs
 * (`CLI_ROUTES`).
 */
export const AGENT_ROUTE_GROUP_LABELS = {
  http: 'With a key or plan',
  cli: 'With a program on this computer',
} as const;

/** A CLI route's one model (`cliModelId(route)`): the program's own default, named by the program. */
export const AGENT_CLI_MODEL_LABELS: Readonly<Record<CliRoute, string>> = {
  'claude-code': 'Claude Code default',
  antigravity: 'Antigravity default',
  pi: 'Pi default',
};

/**
 * The Local program section of Agent Settings on a CLI route (`agent-cli-panel.feature.md`,
 * cli-account-guidance and cli-detection-wording). Shown in place of the key and ChatGPT sections.
 * frost only knows whether the executable was found (`AgentSetupView.ready`), never whether the
 * program is signed in or has allowance left, so no line says it is.
 */
export const AGENT_CLI_WORDS = {
  title: 'Local program',
  /** Per route: what to do outside frost before the first message. */
  setup: {
    'claude-code': 'Install Claude Code and sign in from a terminal. You can use a Claude subscription that includes Claude Code.',
    antigravity: 'Install Antigravity CLI and sign in from a terminal. It may use its own tools without frost’s approval. frost asks before each message.',
    pi: 'Install Pi and sign in from a terminal. Choose a built-in provider. Pi extensions are disabled in frost.',
  } satisfies Readonly<Record<CliRoute, string>>,
  /** The executable's name precedes these (`claude`, `agy`, `pi`: `CLI_EXECUTABLES`). */
  found: 'was found on this computer. frost can’t check sign-in or remaining usage.',
  missing: 'wasn’t found on this computer. Install it and sign in from a terminal.',
  /** The checklist's program line: its label, then `found` / `missing` after the executable's name. */
  checklistLabel: 'Program',
  account: 'Messages use the program’s account, default model and usage allowance. frost never reads or stores its credentials.',
  trust: 'Only use a program you trust. It runs outside the agent sandbox and receives chat messages, page data and tool results.',
  retention: 'The program and its provider may keep copies even after you delete this chat in frost.',
  /** AI checks never start a program (`agent-cli.feature.md`, cli-chat-only). */
  aiChecks: 'AI checks don’t run on a local program. Choose a route with a key or plan to use them.',
} as const;

/** Main asks once per Antigravity turn, before starting any program. */
export const ANTIGRAVITY_CONFIRMATION = {
  type: 'warning',
  message: 'Send this message to Antigravity?',
  detail: 'Antigravity receives the conversation, page data and tool results for this turn. It may keep copies and use its own tools, including web search and browser actions, without asking for approval in frost. Only continue if you trust the program and the content you’re sharing.',
  buttons: ['Cancel', 'Send once'],
  defaultId: 0,
  cancelId: 0,
  noLink: true,
} as const;

/** The catalogue models' names (a ChatGPT model's name is its account list's `display_name`). */
export const AGENT_MODEL_LABELS: Readonly<Record<ModelId, string>> = {
  'anthropic/claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'anthropic/claude-opus-5-5': 'Claude Opus 5.5',
  'openai/gpt-5': 'GPT-5',
  'openai/gpt-5-mini': 'GPT-5 mini',
  'google/gemini-4-argon': 'Gemini 4 Argon',
  'google/gemini-3.8-flash': 'Gemini 3.8 Flash',
  'spacexai/grok-4.7': 'Grok 4.7',
  'spacexai/grok-4.20-non-reasoning': 'Grok 4.20 (no reasoning)',
};

/**
 * The model select's group headings, one per provider (Phase 8 Task 7: the catalogue's models are
 * grouped by provider; a ChatGPT account's models are one ungrouped list).
 */
export const AGENT_MODEL_PROVIDER_LABELS: Readonly<Record<ModelProvider, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  spacexai: 'xAI',
};

/**
 * The reasoning select's level names (Phase 8 Task 9, Decision 8), one per `REASONING_EFFORTS` value.
 * `auto` sends nothing, so the model uses its own default. A model offers only some of the levels
 * (`AgentSetupView.reasoning.levels`); the panel names none it does not offer.
 */
export const AGENT_REASONING_LABELS: Readonly<Record<ReasoningEffort, string>> = {
  auto: "Auto (the model's default)",
  off: 'Off',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

/** On an OpenAI model `off` is sent as OpenAI's lowest level, so the select calls it that (`modelProvider` is `openai`). */
export const AGENT_REASONING_OPENAI_OFF_LABEL = 'Minimal';

/** One line under the reasoning select: what a higher level costs. */
export const AGENT_REASONING_HINT = "Higher levels are slower and use more of your key's or plan's allowance.";

/**
 * Said, with the select disabled and showing Auto, when the selected model offers no level to choose
 * (a Grok model; a ChatGPT model the account's list advertises no levels for, or before it has).
 */
export const AGENT_REASONING_UNAVAILABLE = 'This model offers no reasoning levels to choose from, so it always uses its own default.';

export const AGENT_KEY_SLOT_LABELS: Readonly<Record<CredentialSlot, string>> = {
  gateway: 'AI Gateway key',
  anthropic: 'Anthropic API key',
  openai: 'OpenAI API key',
};

/** Whether a slot holds a key: the panel never shows a stored key, or any part of one. */
export const AGENT_KEY_SET_LABEL = 'Key saved';
export const AGENT_KEY_UNSET_LABEL = 'No key';

/** How well a stored key is protected (`KeyProtection`), said plainly. */
export const AGENT_KEY_PROTECTION_MESSAGES: Readonly<Record<KeyProtection, string>> = {
  os: 'Stored in your system keychain',
  weak: "No system keychain is available, so frost can't store a key here",
  unavailable: "No system keychain is available, so frost can't store a key here",
};

/** What Save says for each `agent.setKey` answer (the key itself is never echoed). */
export const AGENT_SET_KEY_MESSAGES: Readonly<Record<AgentSetKeyResult, string>> = {
  stored: 'Key saved.',
  invalid: "That doesn't look like a key. Check it and try again.",
  'no-keychain': "No system keychain is available, so frost can't store a key here.",
  failed: 'The key could not be saved. Try again.',
};

/** What a tool card's status chip says. */
export const AGENT_TOOL_STATUS_LABELS: Readonly<Record<AgentToolCardView['status'], string>> = {
  requested: 'Requested',
  'awaiting-approval': 'Waiting for you',
  running: 'Running',
  done: 'Done',
  denied: 'Denied',
  failed: 'Failed',
  expired: 'Expired',
};

/** The approval card's buttons; "Always allow on this site" only when the request is `grantable`. */
export const AGENT_APPROVAL_BUTTONS = { deny: 'Deny', allowOnce: 'Allow once', allowAlways: 'Always allow on this site' } as const;

/** What the approval card says when an answer didn't take (`agent.answerApproval`). */
export const AGENT_ANSWER_MESSAGES: Readonly<Record<Exclude<AgentAnswerResult, 'answered' | 'granted'>, string>> = {
  unknown: 'That request is no longer waiting.',
  'not-grantable': "This call can't be allowed for the whole site. Allow it once or deny it.",
  invalid: 'That answer was not accepted.',
};

/** Said on every tool card's output and every MCP approval: tool output is untrusted data. */
export const AGENT_UNTRUSTED_OUTPUT_LABEL = 'Output (untrusted data, shown as text)';
export const AGENT_MCP_APPROVAL_NOTE = 'This tool comes from an MCP server frost does not vouch for. Its input and output are untrusted.';

// ---- Phase 11 Task 9: @-attached tabs (`agent-attach.feature.md`) -------------------------------

/** The composer's `@` menu and chips, in frost's own words. */
export const AGENT_ATTACH_WORDS = {
  /** The composer's button that opens the menu (typing `@` opens it too). */
  button: 'Attach a tab',
  menuLabel: 'Attach a tab to this chat',
  /** No other open web tab to offer. */
  none: 'No other web pages are open to attach.',
  /** All `MAX_CHAT_ATTACHMENTS` are used. */
  full: 'This chat already has three tabs attached. Detach one first.',
  detach: 'Detach',
  /** The empty chat's hint. */
  hint: 'Type @ to let the agent read another open tab too.',
} as const;

/** A chip's state, said beside it (`ready` says nothing). */
export const AGENT_ATTACHMENT_STATE_LABELS: Readonly<Record<AgentAttachmentState, string>> = {
  ready: '',
  changed: 'Moved on',
  closed: 'Closed',
};

/** What a refused attach says (in the menu). */
export const AGENT_ATTACH_MESSAGES: Readonly<Record<Exclude<AgentAttachResult, 'attached'>, string>> = {
  'not-attachable': 'That tab can no longer be attached.',
  'already-attached': 'That tab is already attached.',
  full: AGENT_ATTACH_WORDS.full,
  'unknown-chat': 'That chat is no longer available.',
};

// ---- The chat on AI Elements (plan `docs/plans/agent-ai-elements.md`) -----------------------------

/**
 * Decision 10: the empty chat's starter prompts, drawn with the `Suggestion` control. A press sends the
 * label as the user's message through the ordinary send path (as typing it would), and nothing else.
 */
export const AGENT_STARTER_PROMPTS = ['Fix my title and description', "What lowers this page's score?", 'Check the heading outline', 'Is this page indexable?'] as const;

/** Decision 10: the empty chat's heading and hint (the attach hint, `AGENT_ATTACH_WORDS.hint`, follows them). */
export const AGENT_EMPTY_WORDS = {
  title: 'Ask about this page',
  text: "The agent reads the page's audit, facts and text. It asks you before it opens a page, clicks or runs code.",
} as const;

/** Decision 10: the setup checklist's words (a `Card` of `Item` rows, then the settings button). */
export const AGENT_SETUP_WORDS = {
  title: 'Set up the agent',
  text: 'A few things are needed before it can answer.',
  open: 'Open agent settings',
} as const;

/**
 * Decision 6: one trace row's title, by what the call is doing. A frost tool's three titles say what it
 * does while it runs (`doing`, also before main's broker has it), once it is done (`done`) and when it
 * failed (`failed`). Any other tool (an MCP server's) uses `AGENT_TRACE_OTHER`'s verbs before its label.
 * A denied, expired or waiting call reads `AGENT_TRACE_STATE_TITLES` with the tool's label.
 */
export const AGENT_TRACE_TITLES: Readonly<Record<AgentToolName, { readonly doing: string; readonly done: string; readonly failed: string }>> = {
  page_audit: { doing: "Reading this page's SEO audit", done: "Read this page's SEO audit", failed: "Failed to read this page's SEO audit" },
  page_data: { doing: "Reading this page's facts", done: "Read this page's facts", failed: "Failed to read this page's facts" },
  page_text: { doing: "Reading this page's visible text", done: "Read this page's visible text", failed: "Failed to read this page's visible text" },
  navigate: { doing: 'Opening a web address in this tab', done: 'Opened a web address in this tab', failed: 'Failed to open a web address in this tab' },
  click: { doing: 'Clicking something on this page', done: 'Clicked something on this page', failed: 'Failed to click something on this page' },
  execute_javascript: { doing: 'Running JavaScript on this page', done: 'Ran JavaScript on this page', failed: 'Failed to run JavaScript on this page' },
  serp_results: { doing: 'Looking up search results', done: 'Looked up search results', failed: 'Failed to look up search results' },
  search_intent: { doing: "Classifying a query's search intent", done: "Classified a query's search intent", failed: "Failed to classify a query's search intent" },
  run_ai_search: { doing: 'Asking an AI search engine', done: 'Asked an AI search engine', failed: 'Failed to ask an AI search engine' },
  gsc_performance: { doing: "Reading a page's search performance", done: "Read a page's search performance", failed: "Failed to read a page's search performance" },
  visibility_probes: { doing: "Reading this page's last visibility probes", done: "Read this page's last visibility probes", failed: "Failed to read this page's last visibility probes" },
  run_visibility_probes: { doing: 'Fetching this page as crawlers would', done: 'Fetched this page as crawlers would', failed: 'Failed to fetch this page as crawlers would' },
  read_attached_tab: { doing: 'Reading an attached tab', done: 'Read an attached tab', failed: 'Failed to read an attached tab' },
  // Decision 7: the card itself is drawn in the reply, after the text.
  show_surface: { doing: 'Drawing a card', done: 'Drew a card', failed: 'Failed to draw a card' },
};

/** Decision 6: another tool's title is one of these verbs, then its label (`Ran: Untrusted tool from …`). */
export const AGENT_TRACE_OTHER = { doing: 'Running', done: 'Ran', failed: 'Failed to run' } as const;

/** Decision 6: a call that was not run, then the tool's label (`Denied: Run JavaScript on this page`). */
export const AGENT_TRACE_STATE_TITLES = { 'awaiting-approval': 'Waiting for you to allow', denied: 'Denied', expired: 'Expired' } as const;

/** Decision 6: the folded parts of a trace row (the output's caption stays `AGENT_UNTRUSTED_OUTPUT_LABEL`). */
export const AGENT_TRACE_INPUT_LABEL = 'Input';

/** Decision 5: the reply's footer (`MessageFooter`). Copy copies the reply's Markdown; Retry sends the last user message again. */
export const AGENT_MESSAGE_ACTIONS = { copy: 'Copy', copied: 'Copied', retry: 'Retry' } as const;

/** Decision 9: the message box's toolbar menus and buttons, in frost's words. */
export const AGENT_TOOLBAR_WORDS = {
  skill: 'Skill',
  /** The Skill menu's first choice: no skill, a typed message. */
  noSkill: 'Write a message',
  noSkillHint: 'No skill, just ask',
  skillSearch: 'Search skills',
  skillMenu: 'Choose a skill',
  modelMenu: 'Choose the model',
  effortMenu: 'Choose the reasoning effort',
  /** The Effort button's short word for Auto (the menu says "Auto (the model's default)"). */
  effortAuto: 'Auto',
  send: 'Send',
  stop: 'Stop',
  run: 'Run skill',
  context: 'Context used',
  hint: 'Enter to send · Shift+Enter for a new line',
  placeholder: 'Ask about this page',
  placeholderRunning: 'The agent is working…',
} as const;

/** Decision 4: what a Markdown image is drawn as (a link, never loaded), before its alt text. */
export const AGENT_MARKDOWN_IMAGE_LABEL = 'Image';

/**
 * Decision 11: the test ids the redrawn chat adds (every id the e2e suite used before keeps its name).
 */
export const AGENT_CHAT_TEST_IDS = {
  /** The reply's Markdown (inside `agent-assistant-text`). */
  markdown: 'agent-markdown',
  /** A link in a reply: an `http:` or `https:` URL, opened in a new frost tab on click. */
  link: 'agent-markdown-link',
  /** An image in a reply, drawn as a link that is never loaded. */
  image: 'agent-markdown-image',
  /** A reply's trace (its tool rows, in call order). */
  trace: 'agent-trace',
  /** A trace row's fold button (opens the input and output). */
  traceToggle: 'agent-tool-toggle',
  /** The reply's surfaces (each accepted `show_surface` card, after the text). */
  surfaces: 'agent-surfaces',
  /** The reply's footer and its buttons. */
  footer: 'agent-message-footer',
  copy: 'agent-message-copy',
  /** The polite live region that announces "Copied". */
  copyStatus: 'agent-message-copy-status',
  retry: 'agent-message-retry',
  /** The empty chat's starter prompts. */
  starters: 'agent-starters',
  starter: 'agent-starter',
  /** The message box's toolbar and menus. */
  toolbar: 'agent-toolbar',
  skillOption: 'agent-skill-option',
  skillMenu: 'agent-skill-menu',
  modelMenu: 'agent-model-menu',
  modelOption: 'agent-model-option',
  effortMenu: 'agent-effort-menu',
  effortOption: 'agent-effort-option',
  context: 'agent-context',
  /** Under the box: a Model or Effort choice main refused. */
  toolbarMessage: 'agent-toolbar-message',
} as const;

// ---- Surface polish (plan `docs/plans/surface-polish.md`, PR 11) -----------------------------------

/**
 * The panel's views. `chat` has no way back; `chats` and `settings` go back to the chat; every other
 * one is a page of Agent settings and goes back there (`agentViewBack`).
 */
export const AGENT_VIEWS = ['chat', 'chats', 'settings', 'route', 'keys', 'history', 'process', 'mcp', 'grants', 'skills'] as const;
export type AgentView = (typeof AGENT_VIEWS)[number];

/** The header's title in every view but the chat, whose title is the chat's own name. */
export const AGENT_VIEW_TITLES: Readonly<Record<Exclude<AgentView, 'chat'>, string>> = {
  chats: 'Chats',
  settings: 'Agent settings',
  route: 'Model and route',
  keys: 'Keys',
  history: 'Chat history',
  process: 'Agent process',
  mcp: 'MCP servers',
  grants: 'Site grants',
  skills: 'Skills',
};

export function agentViewBack(view: AgentView): 'chat' | 'settings' | null {
  if (view === 'chat') return null;
  return view === 'chats' || view === 'settings' ? 'chat' : 'settings';
}

/** The views with the message box: it steps aside in Agent settings and its pages (while a request waits, the line with Stop is in every view). */
export const agentViewHasComposer = (view: AgentView): boolean => view === 'chat' || view === 'chats';

export const AGENT_HEADER_WORDS = {
  switchChat: 'Switch chat',
  back: { chat: 'Back to the chat', settings: 'Back to Agent settings' },
} as const;

/** The empty chat's card: the audit the SEO Sheet already ran, its worst findings each ready to ask about. */
export const AGENT_EMPTY_AUDIT_WORDS = {
  score: 'Health score',
  toFix: 'to fix',
  nothingToFix: 'nothing to fix',
  findings: 'Findings to ask about',
  ask: 'Ask',
  starters: 'Or ask about this page',
} as const;
/** How many findings the empty chat offers, most serious first. */
export const AGENT_EMPTY_FINDINGS = 3;
/** What a press on a finding sends: frost's own sentence around the rule's title. */
export const agentFindingPrompt = (title: string): string => `Explain "${title}" on this page and how to fix it.`;

/** A finished reply. */
export const AGENT_REPLY_WORDS = {
  askNext: 'Ask next',
  /** Over the reply's own words, in the order it wrote them, when its closing sentence leads. */
  asWritten: 'The reply in the order it was written',
} as const;
/** The longest closing sentence that leads its reply. */
export const AGENT_LEAD_MAX_CHARS = 160;

/** The approval card's words around the request. */
export const AGENT_APPROVAL_WORDS = {
  openAddress: 'Open this address in this tab?',
  /** The asking chat works in a tab other than the one on screen (or it isn't known to be this one). */
  openAddressElsewhere: "Open this address in the chat's tab?",
  waiting: 'Waiting for your answer',
  site: 'Site',
  page: 'Page',
  data: 'Data in address',
  noData: 'None',
  youAreOn: 'You are on',
  askedBy: 'Asked by',
  /** What the card's two scrolling parts are called. */
  addressArea: 'The whole address',
  detailsArea: 'Details',
  sameSite: 'Same as this page',
  otherSite: 'Another site',
  notSecure: 'Not secure',
  exactInput: 'Exact input',
  note: 'Esc denies. Once means it asks again next time.',
  /** The panel is too low to read the request in, whatever gives way: the Allow buttons stay disabled. */
  noRoom: 'No room to read this. Make the panel taller to allow it.',
} as const;

/** The chat list's day headings, in order, and the open chat's tag. */
export const AGENT_CHAT_DAYS = ['Today', 'Yesterday', 'Earlier'] as const;
export const AGENT_CHAT_LIST_WORDS = {
  openNow: 'Open now',
  rename: 'Rename',
  archive: 'Archive',
  unarchive: 'Unarchive',
  export: 'Export…',
  delete: 'Delete',
  more: 'More actions',
  changeRetention: 'Change',
} as const;

/** Agent settings' first page: the route drawn, then a row per page with its current value. */
export const AGENT_SETTINGS_WORDS = {
  path: 'The path to the model',
  app: 'frost',
  appPlace: 'On this computer',
  pathNote: "Your messages and the page text the agent reads go along this path. Keys stay with frost's main process.",
  noKey: 'No key yet',
  keySaved: 'Key saved',
  /** The route works with no key saved here. */
  ready: 'Ready',
  addKey: 'Add key',
  signIn: 'Sign in',
  chooseModel: 'Choose a model',
  setUp: 'Set up',
  change: 'Change',
  reasoning: 'Reasoning',
  mayDo: 'What it may do',
  onComputer: 'On this computer',
  none: 'None',
  idleProcess: 'Starts with your first message',
} as const;
/** Short names for the drawn route's middle step (the select keeps `AGENT_ROUTE_LABELS`). */
export const AGENT_ROUTE_SHORT_LABELS: Readonly<Record<ModelRoute, string>> = {
  gateway: 'AI Gateway (Vercel)',
  'byok-anthropic': 'Anthropic',
  'byok-openai': 'OpenAI',
  chatgpt: CHATGPT_UI.routeLabel,
  'claude-code': 'Claude Code',
  antigravity: 'Antigravity',
  pi: 'Pi',
};

/** Site grants' table: who is asked, for every kind of tool. */
export const AGENT_ASK_TABLE = {
  title: 'Will it ask me?',
  acting: { label: 'Opening pages, clicking', help: 'And fetching a page as crawlers do. Not on the sites below', answer: 'Asks first' },
  running: { label: 'JavaScript, MCP tools', help: 'And AI search queries. No site can be exempt', answer: 'Asks every time' },
  sites: "Sites that don't ask",
  since: 'Since',
} as const;

/** The skill library's groups, by the job a skill does; the user's own come last, under "Your skills". */
export const AGENT_SKILL_JOBS = [
  { label: 'Check this page', skills: ['audit-this-page', 'content-quality-review', 'check-structured-data', 'check-hreflang', 'diagnose-rendering', 'check-crawl-and-indexing'] },
  { label: 'Write', skills: ['rewrite-title-meta', 'internal-link-suggestions', 'content-brief', 'rewrite-page-content', 'write-social-tags'] },
  { label: 'Search results and traffic', skills: ['match-page-to-queries', 'diagnose-search-performance', 'analyse-serp'] },
] as const;
/** A built-in skill no job lists is never hidden: it goes here. */
export const AGENT_SKILL_OTHER_JOB = 'Other';
export const AGENT_SKILLS_WORDS = { more: 'Import and export', fullText: 'Full text', loading: 'Loading…', unavailable: 'That skill is no longer available.' } as const;

/** The test ids this redesign adds. */
export const AGENT_POLISH_TEST_IDS = {
  back: 'agent-back',
  headTitle: 'agent-head-title',
  switchChat: 'agent-switch-chat',
  emptyAudit: 'agent-empty-audit',
  finding: 'agent-empty-finding',
  turn: 'agent-turn',
  lead: 'agent-reply-lead',
  steps: 'agent-steps',
  asWritten: 'agent-reply-as-written',
  askNext: 'agent-ask-next',
  site: 'agent-approval-site',
  path: 'agent-approval-path',
  data: 'agent-approval-data',
  exactInput: 'agent-approval-exact',
  noRoom: 'agent-approval-no-room',
  waiting: 'agent-waiting',
  day: 'agent-chats-day',
  chatMore: 'agent-chat-more',
  chatTime: 'agent-chat-time',
  changeRetention: 'agent-chats-retention',
  routeCard: 'agent-route-card',
  routeAction: 'agent-route-action',
  modelAction: 'agent-model-action',
  /** A settings row: `agent-open-<page>`. */
  openPage: 'agent-open-',
  keychainWarning: 'agent-route-keychain',
  askTable: 'agent-ask-table',
  grantSite: 'agent-grant-site',
  grantSince: 'agent-grant-since',
  skillGroup: 'agent-skill-group',
  skillsMore: 'agent-skills-more',
  skillText: 'agent-skill-text',
  skillOpen: 'agent-skill-open',
} as const;
