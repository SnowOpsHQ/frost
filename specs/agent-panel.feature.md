# Feature: The agent panel (renderer)

Spec: `specs/agent-panel.spec.ts` (`AGENT_PANEL_WIDTH`, `AGENT_PANEL_STORAGE_KEY`,
`AGENT_PALETTE_*_ID`, the words: routes, models, model providers (`AGENT_MODEL_PROVIDER_LABELS`), key slots, `AGENT_KEY_PROTECTION_MESSAGES`,
`AGENT_SET_KEY_MESSAGES`, `AGENT_TOOL_STATUS_LABELS`, `AGENT_APPROVAL_BUTTONS`,
`AGENT_ANSWER_MESSAGES`), `specs/agent-session.spec.ts` (`AgentState`, `APPROVAL_ENABLE_DELAY_MS`,
`EXECUTE_JS_APPROVAL_NOTE`, `MODEL_CONTEXT_WINDOWS`, the seam's switch). Phase 5 Task 6b
(`docs/plans/phase-5-ai-agent.md`, decisions 8–9; Task 4's review on approval cards).
Code: `apps/desktop/src/renderer/agent-view.ts`, `agent-actions.ts`, `agent-palette.ts`,
`hooks/useAgentState.ts`, `components/agent/*` (styles: `components/agent/agent.css`). Each line maps
to one named test.

## Decisions
- **One header, every view** (`docs/plans/surface-polish.md`, PR 11). A 48px row. In the chat its title is the
  chat's name ("New chat" until it has one), a button that opens the chat list; in every other view it is the
  view's name (`AGENT_VIEW_TITLES`) after a back arrow. Chats and Agent settings go back to the chat, every
  settings page to Agent settings (`agentViewBack`). New chat, Chats, Agent settings and Collapse keep their
  places in all of them. A move inside the panel puts focus on the new view's back arrow, or on the message box
  in the chat. The message box steps aside in Agent settings and its pages (`agentViewHasComposer`) and stays
  mounted, so what was typed is there on the way back. While a request waits, the line with Stop that stands in the
  message box's place is there in every view, so the card's answers stay where they are from one to another. Opened from the row's toggle, the panel shows the chat
  when it was left on a view without the message box, because that is where focus goes.
- **Seasonal scenery** stands on the message box unless App Settings turned it off. It is decoration: nothing here
  depends on it (`agent-scenery.feature.md`).
- **Layout.** The workspace row is the SEO sidebar (its rail at the window's edge, then its
  panel) | page | agent, floating sheets `WORKSPACE_GAP` apart (`workspace-layout.feature.md`).
  Both panels may be open; each gives way before the page goes under
  `PAGE_MIN_WIDTH` (the page sheet's outer width; the page area inside it is then 312px), and the page
  area shrinks (its box is reported to main, so the tab's view never covers a panel). Collapsed, the
  agent takes no room in the row: no rail and no gap, so the page sheet reaches the workspace's right
  inset (it was a 40px rail with its toggle, which the owner
  found took space when not in use); open, a panel `AGENT_PANEL_WIDTH` wide. Every launch starts closed, ignoring the legacy preference.
  A new approval can still open the panel.
- **Toggle.** The last Chrome Row control is a `.tool` with the agent's spark
  icon, named "AI agent", pressed (`aria-pressed`) while the panel is open and drawn pressed as the
  SEO sidebar's toggle is (the same `.sidebar-toggle` rules and guards), its title saying what a
  click does ("Open the AI agent" / "Collapse the AI agent"). While the panel is collapsed it carries
  the badge the rail's button had (`toggleBadge`: an approval waiting, else a turn running), cut out
  of the row's `--bg-window`. The open panel keeps its header's Collapse button. The palette has
  "Toggle AI agent" (plus "AI agent settings" and "New AI agent chat"). No keyboard shortcut:
  shortcuts are main's menu table, not the panel's. The open state is one source of truth
  (`useAgentPanel`, held by `App.tsx` and passed to the row and the panel, as the SEO sidebar's is).
  **Focus:** opening (the row's toggle, the palette's toggle) moves focus to the composer; collapsing
  (the header's Collapse, the row's toggle, the palette's toggle) moves it to the row's toggle. Each
  palette request moves focus into what it shows, even when the panel was already there (the palette
  restores none): "AI agent settings" to the head's settings button, "New AI agent chat" and "Run
  skill: {name}" to the composer. The composer's focus is its message field, or its skill picker
  while a picked skill replaces that field. While a request waits there is no message box: focus goes to the
  approval card itself, where Escape denies, never to a button. While a turn runs the message box is disabled: focus
  goes to Stop, and to the message box when the turn ends. A new approval never takes focus. If it hides
  the focused SEO Sheet, the SEO Rail keeps the user's place (`workspace-layout.feature.md`, folding-the-active-dock).
- **Focus is never lost** (`hooks/useHeldFocus.ts`). A focused control in the panel that is removed, disabled or hidden
  leaves focus on the nearest box around it that is still there: Tab goes on from the same place, and Escape is heard.
  Never on another control. Focus that is held for one control is not free for another's: a turn that ends gives the
  message box only what was held for it, for the conversation or for a request. A control that was only disabled (a button while it
  works, the message box during a turn) has focus again when it can take it, unless the user moved on. A better place
  is named where there is one: the row's button when its rename field closes or its menu takes the export formats
  away, the message box after a turn, the first action of the ChatGPT plan's next state.
- **A key held down presses nothing new.** Where Enter or Space brought focus to another control, or another button took
  the pressed one's place, its repeats do nothing there: they press no button and send no message. They repeat only
  where they are typed. The request's answers have their own rule (below).
- **State.** The panel renders main's `AgentState` only, long-polled over `agent.watch` with backoff
  on error and a short pause after an answer that didn't advance the version (never a tight loop).
  Every `useAgentState` caller reads one shared poll (issue #25, Efficiency: never one each against
  `MAX_PENDING_AGENT_WATCHES`); a caller mounting while it runs sees its state at once, and unmounting
  the last caller aborts the poll in flight and forgets the state (the next caller starts afresh). Intents go over the sender-guarded `agent.*` procedures, each with a
  safe fallback on an IPC failure.
- **Inert text** (plan `docs/plans/agent-ai-elements.md`, Decision 4). Only the assistant's reply is
  read as Markdown; user text, page text, tool input and output, and approval facts are React text
  children only. Tool output sits in a `<pre>` under "untrusted data, shown as text".
  The reply is parsed to a tree (`mdast-util-from-markdown` with the GFM extension: tables,
  strikethrough, task lists, autolinks), never to an HTML string, and `markdown.tsx` draws an
  allowlist of its nodes as React elements: paragraph, text, strong, emphasis, delete, inline code,
  code (a plain `CodeBlock`), list and list item (a task's box drawn read-only), heading (one body-size
  heading style for h1–h6), blockquote, thematic break, table, break and link. Every other node is
  drawn as its text: raw `html` as its literal source, a definition or a footnote as text. An image
  (`image`, `imageReference`) is drawn as a link (`AGENT_MARKDOWN_IMAGE_LABEL` and its alt text) and
  is never loaded: a model-written image URL would send data out with no click. Only an `http:` or
  `https:` URL becomes a link; any other scheme (`javascript:`, `data:`, `file:`, a relative URL) is
  drawn as text. A link shows its whole URL as its title and opens in a new frost tab on click (a
  modified click too); the panel never navigates. While a reply streams it is parsed again on each
  delta (its length is the session's bound), and an unclosed fence draws as an open code block.
- **Approvals.** One card at a time: main's oldest pending request, keyed by its id (never
  reordered under the pointer), "N more waiting" behind it. Allow buttons are disabled for
  `APPROVAL_ENABLE_DELAY_MS` after the card appears (and again after the window regains focus, and
  while the tab's fullscreen page covers the chrome, or the floating view (a site's permission request, Find) lies over any
  of the card, as it can in a narrow window: `floating-over.ts`, from where main says it is, `BrowserState.floatingAt`).
  Allowing is decided at the click, from what is true then and never from what was last drawn, and only for a
  deliberate press (below). Otherwise nothing is answered and the delay starts again.
  Deny and Escape always work, and so does Stop, in every view of the panel. Escape denies from anywhere in the panel,
  unless something there used it: a menu, a native select, a rename field or an input method that it closes, a search
  field with words to clear. Held on after that, it still denies nothing, and it denies only a request that was there when
  the key went down: the panel has one handler for it, which takes no repeats. "Always allow on this site" only when `grantable`. The card shows the
  page, `navigate`'s full destination (bidi-isolated, right under the title), the chat asking when it isn't the
  one on screen, and the whole input (one press away under "Exact input" when it is only the address already
  shown whole; in the open for everything else); `execute_javascript` its exact code in a scrollable monospace
  block that wraps (nothing hides past its right edge), a hint while more code lies below, and
  `EXECUTE_JS_APPROVAL_NOTE`.
- **What counts as a deliberate press** (`deliberate-press.ts`, a pure state machine; `hooks/useAnswersArmed.ts` feeds
  it). Each press is judged by itself. An Allow button answers for:
  - **A pointer** (mouse, pen or finger): its main button goes down on that button while armed, the same pointer is let
    go on it, and its click is a single one. A cancel, a capture lost while it is down, or another of the mouse's
    buttons going down ends it.
  - **Space**: it goes down on that button while armed, comes up on it, and that release clicks.
  - **Enter**: it goes down on that button while armed, and that very keydown clicks. The press is over with the
    keydown's task, so no later repeat can use it (Control and Enter make no click; the repeat after Control is let go does).
  - **An assistive technology**: a click with no pointer, while armed, that no Enter keydown or Space release of the
    same task explains. A repeat, or a key that went down before the answers armed, for another request or off this
    button, explains its click, and the click is refused.
  The browser must trust every event. A script's change nothing; the most one can do is start the delay again (a scripted
  window focus). A key's repeat never begins a press. Focus leaving the button ends a key's press.
  What starts the delay again ends every press going on: the answers move or change size by 1px or more, the window
  moves, the display's scale changes, the window has focus again, is hidden or is shown again, the tab's page covers the
  chrome, a site's permission request (or Find) comes over the card or goes, there is too little room to read, a click is refused, or an answer wasn't taken. A new request starts afresh.
  What else is down doesn't count, because a browser can't say reliably which keys and pointers are down.
  A request is allowed at most once, unless main says that the answer wasn't taken. Deny and Escape need none of this:
  they answer at once in every state, in the middle of a press and while an Allow is on its way to main (which takes
  whichever comes first).
- **Keys.** A key field per slot is a password input the panel never keeps in state: Save reads it,
  empties it before the call, and shows main's answer. A slot says only "Key saved" / "No key".
  Protection and isolation are said plainly, and a file sandbox is never claimed when the runtime
  reports none: "Agent process: network functions removed. File sandbox: not in effect" on
  Electron 45 (its network functions, not all network access; the cause is Electron, not the
  platform).

## View model (`renderer/__tests__/agent-view.test.ts`)
- **Scenario: agent-panel-starts-closed** — an old saved open flag never reopens the Agent Panel.
- **Scenario: tool-card-status-and-tone** — each status's label and tone; output kept verbatim.
- **Scenario: approval-titles-per-tool** — navigate, click, execute_javascript, MCP, read tools.
- **Scenario: approval-card-shows-whole-input-and-code** — input in full, code as code, queued count.
- **Scenario: approval-names-destination-and-asking-chat** — navigate's URL; another chat by title.
- **Scenario: approval-address-is-parsed** — the site, path and data the URL parser reads: a sign-in name before
  the real host, an international host in punycode, a port, a scheme that isn't `https:`, a page on another
  origin (`http:` against `https:` on one host counts) or none; the site is emphasised only where the text plainly shows it; the exact input folds only when it
  is that address and nothing else.
- **Scenario: approval-names-the-site-of-every-page-tool** — `navigate`'s destination, else the page the call acts
  on; none where no page is named.
- **Scenario: reply-rows-and-lead** — replies grouped between the user's messages; the closing sentence leads
  only of a turn that finished, after a drawn card, when it is the last message, one short line, not a Markdown
  block and not still being written.
- **Scenario: steps-line** — the steps counted and named; attention for a step that failed, was denied, expired
  or is an MCP server's.
- **Scenario: empty-audit-model** — the ready audit's score, band and worst findings, never a notice.
- **Scenario: chat-days-and-times** — Today, Yesterday and Earlier by local day; the hour, then the date.
- **Scenario: route-step** — the drawn route's middle step per route, what is missing and which page fixes it; a
  ChatGPT plan's reason (`chatgptSetupReason`) names the button: Sign in, Sign in again, Turn on plan usage, Choose
  a model, and none while the browser or ChatGPT's model list is awaited.
- **Scenario: always-allow-only-when-grantable**, **answer-messages**, **set-key-messages**.
- **Scenario: context-meter** — tokens against the window with a percentage; tokens only without one.
- **Scenario: setup-checklist-and-protection-wording**, **isolation-wording-is-honest**.
- **Scenario: model-and-route-options**, **composer-keys**, **chat-helpers**.
- **Scenario: model-options-grouped-by-provider** (Phase 8 Task 7) — the model select groups the
  catalogue's models by provider (`MODEL_PROVIDERS` order, `AGENT_MODEL_PROVIDER_LABELS`), the
  same choices as `modelOptions`; a key route shows only its provider's group (no Gemini or Grok
  model), and switching to one from a Gemini or Grok model picks its first model; on the gateway a
  Gemini or Grok model is kept; a ChatGPT account's models are one unlabelled group; no models, no
  group.
- **Scenario: reasoning-options-follow-the-model** (Phase 8 Task 9, Decision 8; `agent-view.test.ts`)
  — the reasoning select offers exactly `setup.reasoning.levels` (main's list for the selected
  model, `auto` first) under `AGENT_REASONING_LABELS`, and shows `setup.reasoning.effort`, the level
  the next turn sends (a stored level the model lacks already reads `auto`: the panel shows "Auto"
  where the stored one does not apply, and the stored one returns on a model that offers it). On an
  OpenAI model (`openai/*`) `off` reads "Minimal" (`AGENT_REASONING_OPENAI_OFF_LABEL`); on a Claude,
  Gemini or Grok model it reads "Off" where offered. Switching the model changes the offered levels
  at once, because they are read from the new setup. A value that is not a level is no choice.
- **Scenario: reasoning-auto-only-explained** (`agent-view.test.ts`, `agent-components.test.ts`) —
  when the model offers only `auto` (a Grok model; a ChatGPT model with no advertised levels) the
  select is disabled, shows Auto, and `AGENT_REASONING_UNAVAILABLE` is said beside it; with more
  levels the select is enabled and that sentence is absent. `AGENT_REASONING_HINT` is always one
  line under the select.

## Components (`renderer/__tests__/agent-components.test.ts`, jsdom)
- **Scenario: tool-output-renders-as-text** — markup in the output stays text; no element is made.
- **Scenario: approval-buttons-arm-after-delay**, **approval-covered-stays-disarmed**.
- **Scenario: approval-escape-denies-and-no-always-unless-grantable**.
- **Scenario: approval-code-hint-and-destination** — the hint while code overflows; the title and Site outside the
  parts that scroll, the same site named beside its comparison, the answers last; the whole address and its
  parts for `navigate`, the exact input one press away; Deny before Allow once, focus on neither.
- **Scenario: approval-allows-only-where-its-answers-armed** — moved with nothing told yet, a key, a pointer, a press
  begun before the move, a press or key held through a new arming and a click with no press each answer nothing and
  start the delay again (a changed display scale too); the whole press in place answers; Deny answers wherever it stands.
- **Scenario: press-traces** (`deliberate-press.test.ts`) — every pair of presses in every order of their tasks: a mouse,
  fingers with new ids, Enter, Space and an assistive click, on either Allow button or off them, whole and not (a repeat, an
  Enter with no click, a release, cancel or click that never comes, another button, focus gone). The delay ends at each
  point or as soon as it can, and at each point the answers move, the window has focus, the card is covered, the request
  is replaced or denied, or an answer isn't taken. What must be allowed is read off the trace by the rule's words, and
  the machine allows that and nothing else; after each trace a fresh press is allowed at once.
- **Scenario: press-delay**, **press-scripts** (`deliberate-press.test.ts`) — what is a move, a delay that was started
  again or is held; a script's event changes nothing at any point of any press.
- **Scenario: approval-refuses-a-repeat-after-a-modified-enter**, **approval-refuses-an-enter-whose-click-comes-late**,
  **approval-refuses-a-press-with-the-mouse's-other-button**, **approval-judges-a-press-by-itself**,
  **approval-scripted-focus-only-delays** — through the card: Control, Alt or Meta with Enter, then its repeat; an
  Enter whose click comes in a later task; a whole press with a button, a key, a finger or the other Enter down, or a
  release lost, answers; a scripted window focus only starts the delay again.
- **Scenario: approval-takes-no-scripted-click**, **approval-forgets-a-press-let-go-elsewhere**,
  **approval-disarms-when-the-window-moves** — the same through the card.
- **Scenario: approval-gone-hears-nothing** — events while the card is being removed fail nothing, and nothing it
  was waiting for (the end of a key's release, a delay) comes after it is gone.
- **Scenario: approval-denies-in-every-state** — Deny and Escape: armed, disarmed, with a pointer or Space down on
  Allow, moved, and with an Allow in flight; the press going on then allows nothing.
- **Scenario: approval-disarms-when-a-neighbour-moves-it** — a neighbour that changes size and moves the answers
  disarms; one that moves nothing doesn't; a move nobody heard starts the delay again when it ends.
- **Scenario: approval-disarmed-keeps-focus-in-the-card** — from either Allow button to the card, once however often
  the answers move; focus on Deny stays; Escape denies.
- **Scenario: approval-needs-room-to-read** — what gives way at each panel height; without room the reason and no
  Allow, whatever the delay; the whole delay once there is room; room lost unheard is read at the click.
- **Scenario: agent-panel-swapped-approval-starts-disarmed** (`agent-panel.test.ts`) — the next
  request's card is disarmed for a whole delay.
- **Scenario: agent-panel-approval-opens-without-changing-the-preference** (`agent-panel.test.ts`) —
  collapsed, the panel renders nothing and the row's toggle is unpressed; a new approval opens it
  (the toggle pressed, its badge gone) and no open state is saved between launches.
- **Scenario: agent-toggle-badge-and-focus** (`agent-panel.test.ts`) — collapsed, the row's toggle
  carries the badge (`running`, then `approval` over it) and none while open; opening from the
  toggle focuses the composer (also when the panel kept another view, such as Agent settings), and collapsing from the header's Collapse, the toggle or the palette's
  toggle focuses the toggle.
- **Scenario: agent-header-toggles-move-focus** (`agent-panel.test.ts`) — Chats and Agent settings in the header put
  focus on the back arrow going in, and on the message box coming back.
- **Scenario: agent-header-titles-and-back** (`agent-panel.test.ts`) — the chat's title is its name and opens
  the list; every other view has its own title and a back arrow to the view `agentViewBack` names, and focus
  follows; the message box is hidden in Agent settings and its pages and keeps its text.
- **Scenario: agent-waiting-replaces-the-message-box** (`agent-panel.test.ts`) — while a request waits the box is
  one line with a Stop that works, and the text typed before is back once the request is answered.
- **Scenario: agent-request-answered-from-every-view** (`agent-panel.test.ts`) — in the chat, the list, Agent settings and
  each of its pages: Stop is there and enabled, and Escape on Back or on Stop denies, once.
- **Scenario: agent-escape-used-inside-never-denies** (`agent-panel.test.ts`) — a row's menu (focus in it, on its button or
  elsewhere), the rename field, an Escape held on, an input method, a search with words; an empty search denies.
- **Scenario: agent-back-during-a-turn-focuses-stop** (`agent-panel.test.ts`) — Back from Agent settings, and the panel
  opened, during a turn; the held Enter doesn't stop it; the message box when the turn ends.
- **Scenario: agent-focus-held-when-its-control-goes** (`agent-panel.test.ts`) — a message sent, Stop pressed, an export
  under way, the focused chat's row deleted and the list with it; focus the user moved or let go of is left alone.
- **Scenario: agent-focus-transfer-while-disabled** (`agent-panel.test.ts`) — if a disabled control still has
  focus when its container takes over, finish that transfer. Keep the container out of the Tab order.
  An intentional move to the Chrome Row releases it, even if the control becomes available again.
- **Scenario: agent-held-escape-denies-one-request** (`agent-panel.test.ts`) — a request that opens the panel is denied and
  focus stays in it; Escape held on Back denies that request and not the next; pressed again, it denies that one.
- **Scenario: agent-held-key-presses-nothing-new** (`agent-panel.test.ts`) — Enter from the header to Back and to a message
  typed before, from "Delete…" to "Delete it", Space and Enter from Back to Stop; typing repeats.
- **Scenario: agent-focus-held-for-one-place** (`agent-panel.test.ts`) — an export under way keeps its focus while another
  chat's turn ends and its rename is answered; a row that moves in the list keeps focus.
- **Scenario: agent-reopened-with-a-request-focuses-the-card** (`agent-panel.test.ts`) — opened by the request, focus
  stays; collapsed and opened again by the user, from any view, the card has it and arms afresh.
- **Scenario: agent-panel-palette-requests-move-focus** (`agent-panel.test.ts`; issue #25) — from the
  palette, settings focuses the settings button and a skill run (or a new chat) the composer (its
  skill picker while a skill is picked, again when the run's turn ends), with the panel closed or
  already open on that view; focus is never left on `<body>`.
- **Scenario: agent-refusal-shows-beside-the-composer-in-every-view** (`agent-panel.test.ts`) — a refused send or skill
  run says why right above the message box, in the chat and Chats; in Agent settings and its pages, where the box steps
  aside, it does so with it and is there on the way back. While a request waits it stands above the line with Stop, in
  every view. In a panel too low for the thread, the message box and what stands with it, their part scrolls; a picked
  skill's page line is right above Run, so the two show together. Dismissing it hides that one everywhere and moves the focus to the message box.
- **Scenario: settings-key-field-never-keeps-the-key** — password input, emptied, never in the DOM.
- **Scenario: reasoning-select-sends-set-reasoning-effort** (Phase 8 Task 9; `agent-components.test.ts`)
  — choosing a level in the Reasoning select (under Model, labelled "Reasoning") calls
  `agentActions.setReasoningEffort(level)` once with that `REASONING_EFFORTS` value (never a label or
  a provider's value) and nothing else; a refused store shows "That choice could not be saved."; the
  select reflects main's state, not the click.
- **Scenario: composer-enter-sends-shift-enter-does-not** — and Stop replaces Send while running.
- **Scenario: composer-keeps-a-draft-per-chat** — text and a picked skill stay with their chat through a switch and
  back; a send clears the draft it was sent from, also when its answer comes after a switch; a refused one keeps it.

## The chat on AI Elements (plan `docs/plans/agent-ai-elements.md`)
- **Messages** (Decision 5). The user's turn is a muted bubble at the end of the line, a skill run's
  name a tag above it. The agent's turn has no bubble: its trace (each tool call, in call order; in the closing line once the reply is complete), its
  Markdown text, the cards its accepted `show_surface` calls drew (inline, after the text, in call
  order), then a footer with Copy (the whole reply's raw Markdown, written by main: `agent.copyMessage`
  names the message, and the chrome never touches the clipboard) and, on the last reply only and only while
  no turn runs, Retry (the last user message's text again through `agentActions.send`; a skill run
  has no Retry). Text and tools are not interleaved.
- **Trace** (Decision 6). Each call is one row: a status icon (a spinner while it runs, a check when
  done, a cross when it failed, a slash when denied or expired, a clock while it waits for you), then a
  title from `AGENT_TRACE_TITLES` (`AGENT_TRACE_OTHER` and the label for another tool;
  `AGENT_TRACE_STATE_TITLES` and the label for a call that was not run). An MCP row keeps its
  "Untrusted" chip. A row with input or output folds open to an Input block and an Output block under
  `AGENT_UNTRUSTED_OUTPUT_LABEL`. Rows are joined by a 1px line. The row keeps `agent-tool-card`,
  `agent-tool-status` (the status in words, `AGENT_TOOL_STATUS_LABELS`), `agent-tool-input`,
  `agent-tool-output`, `agent-tool-untrusted`, `data-tool` and `data-status`.
- **Approval** (Decision 8, redrawn by PR 11). The approval card is a Confirmation: an icon and the title, the
  facts as a list, the code or the exact input in a code block. For `navigate` the title is "Open this address
  in this tab?" ("in the chat's tab?" unless that is the tab on screen), then Site, then the whole address in monospace with its site emphasised, then one row each for
  Page, Data in address, You are on and Asked by. Site always names the site as the browser reads it (punycode, a port
  that isn't the default). Beside it stands how its origin (scheme, host and port) compares with the tab on screen's, only when the asking chat works
  in it: "Same as this page", or "Another site" with You are on among the rows; otherwise the site stands alone. "Not secure" stands beside it unless the scheme is `https:`. A tool that acts on a page names that page's site the same way, with nothing to compare. Data is a sign-in name, the query and the fragment, or "None". All of it comes from the
  URL parser (`approvalAddress`), never from how the text reads. Then Deny and Allow once, equal in size and
  look, Deny first; Always allow on this site under them; and "Esc denies. Once means it asks again next time."
  Focus lands on the card, never on a button. When approval is asked, arming, the queued count, the code-more
  hint and every test id stay. While a request waits, the message box is one line with Stop
  (`agent-waiting`), its typed text kept.
  The title and Site stay in view at the card's top and the answers at its bottom, whatever the length of the address:
  between them the address, the details (the rows and the exact input) and the code each scroll in a part of their own,
  focusable and named, the whole of each readable. The card stands on the panel's lower edge and all that the page or
  the model can change (You are on, the site's comparison, the queued count, the thread) stands above the answers, the
  details at a fixed height for `navigate`, so nothing they do moves Deny or Allow once.
  At least 56px to read in stay between the head and the answers: where they don't fit together, the head scrolls with
  the rest. In a panel lower than 380px (the devtools drawer open, a low window) the whole request is one scroll, its
  closing note in it, and the answers stand on one row under it. What isn't the request gives way to it, by the
  panel's height alone: under 560px the ChatGPT notice and a refused send's, under 380px the plan's usage line, under 240px the message
  box's waiting line with its Stop (Deny and Escape stay). Hidden only: all of it, the notices not dismissed, is back
  once the request is answered. If 56px to read in still isn't left above the answers and the request doesn't show
  whole, the Allow buttons stay disabled and the card says why (`AGENT_APPROVAL_WORDS.noRoom`,
  `agent-approval-no-room`); when there is room again the delay starts from there.
  A move the card can't prevent (a window moved on the screen, which is looked for every 100ms as no event tells of it;
  a window, a drawer or the panel resized or zoomed; a permission bar the page opens;
  the notice dismissed) disables the Allow buttons for the delay again, in the frame that draws
  the move. Focus on an Allow button that is disabled goes to the card, never to a button, so Escape still denies;
  focus anywhere else stays. A page that keeps moving the panel can keep Allow disabled, and nothing else.
- **Message box** (Decision 9). One box: the attachment chips, the skill form while a skill is picked,
  the message field, then a toolbar: Attach, the Skill menu (its search field inside; its icon alone at the
  panel's narrowest), the Model menu (the route's models grouped by provider; `agentActions.setModel`), the
  Effort menu (`reasoningSelect`; `agentActions.setReasoningEffort`), and Send (Stop while the chat runs). The
  Model and Effort buttons show short names (`modelShortLabel`) with the full ones as their titles. Under the
  box, one quiet line: the keys, and how much of the context is used (`ContextMeterModel.short`, the full
  count as its title). The Model, Effort, Skill and Attach menus are disabled while a turn runs: one
  open when a turn starts (from anywhere) closes, and a pick in it writes nothing. The Model and Effort
  menus show what Settings shows, because they write the same settings. The box takes the muted fill
  only while a turn runs, not because Send is disabled. Opened from its button, the Attach menu takes
  focus (its first tab); Escape on the menu or its button closes it and returns focus to the message
  field (the Skill menu's button while a skill is picked). The Skill menu's search clears when it
  closes. What is typed belongs to the chat it was typed in, as its attachments do: the message, the picked skill
  with its page and its fields. Another chat shows its own, and going back shows it again, until it is sent or the
  panel is collapsed. A new chat has one too; a skill or a suggestion that starts a chat leaves it there.
- **Setup and empty** (Decision 10). The setup checklist is a card of rows, each with an ok or warn
  mark, and "Open agent settings". The empty chat opens with the page's own audit, when the SEO Sheet has a
  finished one for the tab the chat works on: score, band, page title, how many findings to fix, and the
  `AGENT_EMPTY_FINDINGS` worst errors and warnings, each a button that asks about it (`agentFindingPrompt`).
  No audit, one still running or one of another tab: the mark and `AGENT_EMPTY_WORDS.title` instead, never a
  made-up score. Then `AGENT_STARTER_PROMPTS` as suggestions, and at the foot what the agent reads, when it
  asks, and the attach hint.
- **A finished reply** (PR 11). A reply is every message the agent wrote between two of the user's
  (`chatRows`). While its turn runs it is drawn as it is written, trace and all, and nothing moves. Ended,
  it ends in one line: the steps it took (`stepsLine`), which fold open to the trace, then Copy and Retry. The
  line starts open when a step failed, was denied, expired or was an MCP server's. When the turn finished (`finished`,
  main's word: not stopped, failed or cut off) and the reply's last message is one short
  line (`AGENT_LEAD_MAX_CHARS`) of plain sentence written after the reply drew a card, that sentence leads the
  reply as its heading (`closingLead`); every other reply keeps its order. With a leading sentence the steps
  line also opens the reply's words in the order they were written. Copy writes the whole reply, in that order.
- **Agent settings** (PR 11). The first page draws the route as three steps, frost, the service or program, and the
  model (`routeStep`, `modelStepText`), with what is missing and the button that fixes it at the step that needs
  it, and the keychain's sentence when no key can be stored. Under it one row per page with its current value:
  Site grants, Skills, MCP servers; Keys, Chat history, Agent process. Each page holds the fields it had.

### Markdown (`renderer/__tests__/agent-markdown.test.ts`, jsdom)
- **Scenario: markdown-draws-the-allowlist** — every allowlisted node becomes its element (`p`,
  `strong`, `em`, `del`, `code`, a `CodeBlock`, `ul`/`ol`/`li` with a disabled checkbox for a task,
  one heading style for every level, `blockquote`, `hr`, `table`, `br`, `a`); nothing is set as HTML.
- **Scenario: markdown-html-is-text** — `<img src=x onerror=…>` and `<script>` in a reply are drawn
  as their literal text; no element is made and nothing runs.
- **Scenario: markdown-image-is-never-loaded** — `![alt](https://…)` and a reference image draw a
  link (`agent-markdown-image`) to the URL with the alt text; no `img` exists and no request is made.
- **Scenario: markdown-only-http-links** — a `javascript:`, `data:`, `file:` or relative link, and a
  link definition, is text, as is a URL with a control character, a space, a backslash or a bidi
  control (entity-encoded or not) and one with no host (`https:///x`); an `https:` link (any scheme
  case) is an `a` whose `href` and title are the normalised URL (punycode host), and a left click
  (also a modified one) or a middle click asks main to open it in a new tab and never navigates the
  panel; a right click opens nothing. An image inside a link is the link's words, never a second link.
- **Scenario: markdown-nesting-is-bounded** — a reply with a line that opens more than
  `MARKDOWN_MAX_DEPTH` quotes or list items, however far its markers are indented (or is indented as
  deep), is drawn whole as plain text, without parsing (lines inside a top-level fenced code block are
  not counted; a long run of `>` or `- ` elsewhere, a log separator say, makes a reply plain text too,
  which is safe); a parse that throws does the same; a reply whose drawing throws shows as plain
  text (`MarkdownBoundary`) and nothing else of the panel changes. While a reply streams, its caret
  ends its last paragraph or heading.
- **Scenario: markdown-streams** — an unclosed fence draws as an open code block; other nodes
  (footnotes, definitions) draw as text.

### Chat (`renderer/__tests__/agent-chat.test.ts`, jsdom)
- **Scenario: trace-rows-title-and-fold** — a row's title per status and tool, the MCP chip, the
  status in words, input and output folded under their captions, the output as text.
- **Scenario: complete-reply-leads-with-its-closing-sentence** — while the turn runs the messages keep their
  order and show their traces; stopped or failed, a cut-off last sentence keeps its place; once it finishes the sentence written after the card comes first, the steps line
  opens the trace and the reply as it was written, and Copy names the reply.
- **Scenario: empty-chat-offers-the-audit** — the score, the worst findings and what a press sends; without a
  finished audit the logo and the title, and no score.
- **Scenario: surfaces-draw-after-the-text** — a message's accepted `show_surface` cards sit after its
  text, in call order; the row reads "Drew a card" and folds only its input.
- **Scenario: message-footer-copy-and-retry** — Copy writes the raw Markdown and announces "Copied"
  in a polite live region; Retry is on the last reply only, hidden while a turn runs, sends the last
  user message's text, and sends once however fast it is pressed again. A skill run has no Retry:
  its shown text is built from its inputs and the page, not the request that ran it.
- **Scenario: starters-send-their-label** — the empty chat's starters send exactly their label, once.
- **Scenario: toolbar-model-and-effort-menus** — the Model menu lists `modelOptionGroups` and sends
  `setModel(id)`; the Effort menu lists `reasoningSelect`'s levels and sends
  `setReasoningEffort(level)`; both are disabled while a turn runs; Effort is disabled when only Auto
  is offered.
- **Scenario: toolbar-skill-menu-searches** — the Skill menu lists "Write a message" and the enabled
  skills by group, its search narrows them, picking one shows its form and Run.

### End to end (`apps/desktop/e2e/agent.e2e.ts`)
- **Scenario: agent-markdown-reply** — a scripted reply with Markdown draws a list, bold text and a
  code block; its raw HTML is text, its image is a link with no image request, a `javascript:` link is
  text, and clicking its https link opens a new tab; the CSP reports nothing.
- **Scenario: agent-toolbar-menus** — the Effort menu opens from the keyboard, moves with the arrows,
  sets the level (Settings shows it) and closes with Escape; the CSP reports nothing and no `<style>`
  or adopted stylesheet exists.
- **Scenario: agent-trace-folds-under-csp** — a finished reply's steps line opens its trace; a folded trace row's input and output are hidden (not
  only marked `hidden`), a click shows them and Enter folds them again; the Skill menu opens, searches,
  closes with Escape and opens again with an empty search; the CSP reports nothing and no `<style>` or
  adopted stylesheet exists.

## Resize (Phase 11 Task 10, Decision 12)
- The open panel's edge next to the page is a separator (`AGENT_PANEL_WIDTH_RANGE`,
  `AGENT_PANEL_WIDTH_STORAGE_KEY`): drag or arrow keys set its width; the tab's view follows.
- **Scenario: narrow-window-shrinks-agent-pane-first** (`renderer/__tests__/sidebar-layout.test.ts`) —
  given both panels open at widths the window cannot hold beside `PAGE_MIN_WIDTH`, when the layout
  is worked out, then the agent panel shrinks to its `min` first, then the SEO sidebar's panel to
  its `min`, and only then do both narrow as before.
- **Scenario: agent-pane-resize** (e2e `agent.e2e.ts`) — dragging the separator 100 px towards the
  page widens the panel and narrows the tab's view by 100 px; ArrowRight narrows it by one step; in a
  narrower window the agent panel gives way before the SEO sidebar's.

## Wiring
- **Scenario: agent-watch-hook-backs-off-and-stops**, **agent-watch-pauses-when-version-does-not-advance**,
  **agent-watch-is-shared-by-every-caller** (`agent-state-hook.test.ts`).
- **Scenario: agent-palette-actions** (`agent-palette.test.ts`).
- **Scenario: agent-styles-are-delimited** (`src/__tests__/agent-styles.test.ts`) — every `.agent`
  rule in `agent.css` (its widths are tokens in `tokens.css`); approved code wraps (the vendored `CodeBlock`'s `pre` wraps
  anywhere, `whitespace-pre-wrap`; `agent.css` sets no `white-space: pre`); no inline style or HTML injection in the
  panel; no Zod schema imported.

## End to end (`apps/desktop/e2e/agent.e2e.ts`, scripted model seam)
- **Scenario: agent-approval-flow** — a scripted navigate shows the card with the whole address,
  its site (the same as this page) and, one click away, the exact input; Allow once is disabled for the delay; allowed, the tab navigates and the scripted text
  streams in; the context meter shows the step's tokens.
- **Scenario: agent-approval-stays-put** — an address of 1,600 characters on another site, at the default panel, at
  320 px and in the 664 px window: title, Site and both answers in view inside the card, the address scrolling to its
  last character; the page rewriting its own address to 1,500 characters while the card waits, armed, moves none of
  them.
- **Scenario: agent-approval-reads-in-a-short-panel** — the devtools drawer open, at 1280×680 and 664×560, for a
  `navigate` that can be always allowed and for a script on a page with a long address: every line of the request
  scrolls to where nothing covers it; both answers stay in the card and where they were while it scrolls and while
  the page rewrites its address.
- **Scenario: approval-waits-under-a-permission-request** (`agent-components.test.ts`; end to end
  **agent-approval-waits-under-a-permission-request**, at 664px) — Allow stays disabled while the site's request lies
  over any of the card, then waits its whole delay; beside the card, or ending above it in a tall window, it changes nothing. Deny works throughout.
- **Scenario: agent-approval-disarms-when-its-answers-move** — the drawer under an armed card closes and opens:
  the answers move with the panel, and Allow once is live in no painted frame until its delay
  has passed again. Pressed before the move and let go after it, it answers nothing; Escape denies with a press going on.
- **Scenario: agent-approval-answers-only-a-deliberate-press** — real input: a mouse, a finger, Enter, Space and the
  browser's own click with no press each answer one request. Refused: a script's click, a press let go elsewhere, the
  right button, Enter held from before focus came to Allow, Enter's repeat after Control and Enter, Space held since before
  the answers armed, and each of the four with the card moved in the same task as its click. A mouse press with Space
  held, Space with another key in it, and Numpad Enter with Enter held each answer one too.
- **Scenario: agent-approval-disarms-when-the-window-moves** — moved on the screen (skipped where the window manager
  places windows itself).
- **Scenario: agent-approval-disarms-however-it-moves** — in a tall panel with a short request: the panel dragged
  wider, the window's page made smaller and larger as a zoom does.
- **Scenario: agent-request-answered-from-settings** — in Agent settings and back the answers stay armed and where they
  were, with Stop in view; Escape on Back denies, and held on leaves the next request; Stop there ends the turn.
- **Scenario: agent-focus-stays-in-the-panel** — real focus: Back during a turn is on Stop, which a held Space doesn't press, a sent message's field has it
  again after the turn, and a deleted chat's row leaves it in the list, where Tab goes on.
- **Scenario: agent-notice-and-skill-page-fit-a-short-panel** — the drawer open, at 1280×680 and 664×560: a refusal,
  and a picked skill's other-tab line together with Run, can each be read whole. Refused with Run in view and in focus,
  the refusal comes into view by itself, and the focus stays on Run (`agent-refusal-comes-into-view`). While a request waits the refusal
  gives way to it (two lines of the request, Deny in view) and is back once it is answered.
  While the form is open, the previous short reply remains in view. Scrolling
  back leaves at least 44 px for the conversation beside Jump to latest. Neither
  can paint over the form or intercept clicks on the refusal.
- **Scenario: agent-and-tall-drawer** — at 664×540 with the SEO Devtools Drawer at its
  tallest, a short reply remains visible above the Agent Composer. The message field,
  the Chats View search field and chat choices are reachable without resizing. Keep
  room for the thread and let a long composer scroll. In a short Chats View the
  retention note scrolls with the list so it cannot cover the search field. Keep the full
  search hint beside the Active and Archived filters. An Approval Card keeps its own
  space and arming rules. Collapsing the panel restores the drawer's previous height.
- **Scenario: agent-approval-needs-room-to-read** — the drawer as tall as it goes, at 1280×680 and 664×560: the message
  box gives way, at least 56px to read in, every line of the address readable. In a window too low even so: the
  reason and Deny in view and no Allow; made taller, the whole delay.
- **Scenario: agent-panel-keeps-the-page-view-clear** — open, the tab's view ends at the panel's left
  edge; collapsed, it widens again, the page card reaching the workspace's right inset (no rail, no
  gap) and the view with it.
- **Scenario: agent-approval-deny** — denied: no navigation, the card says Denied, the chat goes on.
- **Scenario: agent-stop** — Stop during an approval, on the line that replaced the message box: the card
  expires, the turn ends and the message box is back.
- **Scenario: agent-execute-js-asks-every-time** — each run asks, with the full code and the note;
  the next card starts disarmed; long code shows the hint and padded code wraps into view; Escape
  denies.
- **Scenario: agent-settings-never-shows-key** — a password field; Save answers honestly
  (`no-keychain` with `--password-store=basic` on Linux; elsewhere a stored key is cleared again);
  the key is in no text, markup or value.
- **Scenario: agent-renders-tool-output-as-text** — page text that looks like markup shows
  literally; no element is made and nothing runs.
- **Scenario: agent-model-and-reasoning-settings** (Phase 8 Task 9, end to end: `agent.e2e.ts`)
  — in the settings the model select lists the Gemini and Grok models under their provider
  headings on the gateway route; choosing a Gemini model offers Auto, Low, Medium and High (Gemini
  3.8 Flash: Auto, Low and High); choosing a Grok model leaves Auto, disabled, with the reason
  said; choosing Medium on a Gemini model is stored (the select still reads Medium after the state
  comes back) and, on switching to a Grok model, reads Auto while the stored level returns on a
  model that offers it.

- **agent-compact-header** (Electron) — At minimum Agent Panel width the
  full Agent Settings heading fits next to Back and the four header tools.
  Keep their accessible names and at least a chip-sized target. Long
  user-defined chat names can still ellipsize.
- **agent-normal-minimum-spacing** (Electron) — At the 320px minimum chosen with
  Home, keep the Agent Header tools and Agent Composer side padding at their
  regular size. Apply the narrower spacing only when the Workspace forces the
  outer panel below 320px. The two 1px edges count toward the outer width.
  Compare layout widths independently of the panel's entrance translation.

- **agent-jump-to-latest** (Electron) — In Chat View, scrolling up to
  read earlier messages pauses following the turn. A new reply keeps
  the reader's place. Offer a compact Jump to latest button below the
  messages only while away from the end. Activating it moves to the latest
  message, puts keyboard focus in the conversation and resumes following
  replies. New chats start at the end. Keep the button out of the way of
  approvals and hide it when there is nothing below to read.
- **agent-approval-while-reading** (Electron) — When an approval arrives
  while Jump to latest has focus, focus moves to the request itself. Escape
  denies that request. The reader stays in place and can still return to
  the latest reply afterwards.
