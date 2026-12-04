# Agent panel on AI Elements: Implementation Plan

> **For agentic workers:** implement task by task: spec first, then red, then green, one conventional
> commit per task. Task 0 is the contract every later task builds on. Lanes A and B touch disjoint
> files (their own CSS files, never a shared one). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** redraw the inside of the agent panel with shadcn AI Elements patterns: the message list,
replies, tool calls, approvals, the empty and setup states, and the message box. The panel's frame,
header, views (Chats, Settings, Grants, Skills, MCP) and every main-process behaviour stay as they
are. The only new behaviours are formatted (Markdown) replies, Copy and Retry under a reply, and the
model and effort menus in the message box. Each of these uses an IPC action that already exists.

**Where this comes from:** the mockup the user approved on 2026-12-03. A static HTML copy is kept as
`docs/plans/agent-ai-elements-mockup.html`. The user's answers:
1. Keep the model picker in the message box's toolbar. This overrides the Signal note that left it
   out of scope.
2. Tool calls become one-line timeline rows that fold open.
3. The Reasoning ("Thought for 4s") line is deferred to issue #69. The runtime drops the
   `reasoning-*` stream parts, and the protocol has no message for them.
4. Replies are formatted (Markdown) and work together with A2UI: `show_surface` cards draw inline in
   the reply.

**Spec sources:** AI Elements (`ui.shadcn.com/docs/ai-elements`; source `github.com/vercel/ai-elements`,
Apache-2.0) and shadcn/ui (`github.com/shadcn-ui/ui`, MIT). Record the upstream commit in each
vendored file's header, as PR #65 did. Existing contracts: `specs/agent-panel.feature.md`,
`specs/agent-surfaces.feature.md`, `docs/plans/agent-surfaces.md`, `specs/design-tokens.spec.ts`
(`TAILWIND_FENCE`, `VENDORED_COMPONENTS`).

## Decisions

1. **Vendored, not installed.** Each pattern is copied into `components/ai-elements/` and each base
   control into `components/ui/`. Every file's header gives the upstream commit, the licence, and
   what frost changed. Each file is listed in `third-party-notices.ts` and in
   `VENDORED_COMPONENTS`. Copy only the parts the panel draws.
2. **No Radix, and no runtime that injects styles.** Under frost's CSP (`style-src 'self'`,
   `trusted-types 'none'`), a `<style>` element or a Trusted Types policy breaks the app.
   - Take the Base UI variant of each pattern. Task 0 proves `@base-ui/react`'s Menu and Collapsible
     under the real CSP with an e2e probe in Electron: no console CSP violation, and the menu opens,
     is keyboard-navigable and closes.
   - If the probe fails, menus are frost's own: a button and a popover list with the
     `tablist-keys`-style key handling already used by the attach menu. Folding uses
     `<details>`/`<summary>`. Record the outcome here.
   - **Outcome (Task 0, 2026-12-03): Base UI passes.** `@base-ui/react` 1.9.0 (released
     2026-10-09), pinned exactly. A Menu (radio items) and a Collapsible were mounted in the
     panel's footer of the built app and driven by a throwaway Playwright test in Electron under
     the real CSP: no console error or warning, no CSP or Trusted Types report, and no `<style>`
     element in the document. The menu opened with Enter on its trigger, moved with the arrow
     keys, closed with Escape (focus back on the trigger) and closed on a chosen item
     (`closeOnClick`); the collapsible opened and closed by click and Enter. Reading the source
     agrees: in 1.9.0 only `Select` and `ScrollArea` render a `<style>` element (the
     scrollbar-hiding rule) and only the slider and tabs indicator a prehydration `<script>`; the
     panel uses neither. So menus are Base UI's Menu (the vendored `dropdown-menu`), the Skill menu
     is a Base UI Popover (its search field sits inside, and a menu's type-ahead would take the
     keys), and trace rows fold with Base UI's Collapsible. The shadcn/ui copies are its Base UI
     variants (`apps/v4/registry/bases/base/ui/*` at the same commit). The e2e scenario
     `agent-toolbar-menus` keeps the check (keyboard, Escape, no CSP report) in the suite.
   - **Council round 1:** the kept checks covered Menu only. `agent-trace-folds-under-csp` now
     folds a trace row and opens the Skill popover, and both e2e scenarios check that no `<style>`
     element or adopted stylesheet exists. `BASE_UI_ALLOWED_IMPORTS` (guarded in
     `design-tokens.test.ts`) allows only the `menu`, `popover` and `collapsible` subpaths: the
     others, and the package root, may inject a `<style>` element or a script.
   - **Cost:** the probe's build grew the chrome's entry script from 1,290,195 B to 1,431,424 B
     (+141 KB minified) for Menu and Collapsible. There is no size guard on the entry bundle in
     the repository (Decision 11 assumed one); sizes are measured and recorded under Task 9.
3. **The Tailwind fence moves from the surface to the panel.** `agent-surface.tw.css` becomes
   `components/agent/agent-panel.tw.css`, imported by `AgentPanel.tsx`.
   - It keeps the `tw` prefix, has no preflight, uses `theme(reference)` with `@theme inline` on
     Signal tokens, and shows focus as an outline.
   - Its `@source` list names the vendored folders and the agent components.
   - `TAILWIND_FENCE` and its guard tests in `design-tokens.test.ts` follow the move, and the
     surface stays lazy.
   - `agent.css` keeps only the rules the views outside the chat still use. Rules the new chat no
     longer uses are deleted, not left behind.
4. **Formatted replies, safely.** Only the assistant's text is parsed as Markdown. User text, page
   text, tool input and output, and approval facts stay React text children.
   - **Parser:** `mdast-util-from-markdown` with the `micromark-extension-gfm` /
     `mdast-util-gfm` pair (tables, strikethrough, task lists, autolinks). It builds a tree and
     never an HTML string. No Streamdown: it pulls in Shiki, KaTeX and Mermaid, and some of them
     inject styles.
   - **Renderer:** frost's own `markdown.tsx` maps an **allowlist** of mdast nodes to React elements:
     paragraph, text, strong, emphasis, delete, inlineCode, code (as a `CodeBlock`, no syntax
     colouring), list, listItem (checkbox shown read-only), heading (drawn at body sizes, h1–h6 →
     one heading style), blockquote, thematicBreak, table, break and link.
   - **Raw HTML:** `html` nodes are drawn as their literal text.
   - **Images:** `image` and `imageReference` are drawn as a link and are **never loaded**. A
     model-written image URL would be a zero-click way to send data out.
   - **Links:** only `http:` and `https:` become links. Any other scheme is drawn as text. A link
     shows its full URL in a tooltip and opens in a new frost tab only on click. A modified click
     does the same; there is no in-page navigation.
   - **Other nodes** (definitions, footnotes) are drawn as text.
   - **Streaming:** the reply is re-parsed on each delta, capped at the message length the session
     already bounds, and an unclosed fence draws as an open code block.
   - **Nesting (council round 1):** a length bound is not a nesting bound. An 8 KB reply of `>`
     overflowed the parser's stack and took the whole chrome down. So: a line opening more than
     `MARKDOWN_MAX_DEPTH` (32) quotes or list items, or indented as deep, makes the whole reply plain
     text before parsing; a parse that throws does the same; a node deeper than the bound is drawn
     as its source; the tree walks are iterative or depth-bounded; and each reply sits in an error
     boundary that falls back to its plain text.
   - **Links (council round 1):** a link's `href` and title are the normalised URL (`URL.href`:
     punycode host). A written URL with a control character, a space, a backslash, a bidi control or
     no host is text. Only a left or middle click opens; a right click does not. An image inside a
     link is the link's words, never a link inside a link.
   - Update the "Inert text" rule in `agent-panel.feature.md` to say this, with scenarios for HTML
     shown as text, an unloaded image, a `javascript:` link drawn as text, and an https link opening
     a tab.
5. **Message layout.**
   - **The user's turn** is a `Bubble` (muted, end-aligned). A skill run shows the skill's name as a
     tag above it (`userMessageSkillLabel`).
   - **The agent's turn** has no bubble. From top to bottom:
     1. the tool **trace** (Decision 6), in call order;
     2. the Markdown text;
     3. the **surfaces**: each `show_surface` call the broker accepted is drawn as its card,
        inline, after the text and in call order (Decision 7);
     4. a `MessageFooter`.
   - `AgentMessageView` keeps text and tools apart and does not interleave them. Interleaving by
     stream part is out of scope; it needs a view change.
   - **MessageFooter:** Copy copies the reply's raw Markdown. Retry appears only on the last reply,
     and only while no turn runs. It resends the last user message's text through
     `agentActions.send` (a skill run has no Retry: see the outcome below).
   - **Outcome (Lane A):**
     - Copy needs a new IPC action, `agent.copyMessage({ chatId, messageId })`. The goal above
       assumed an existing one, but the chrome has no clipboard access: every "Copy" in frost is
       written by main. So the chrome names the message and main writes the text it holds
       (`AgentCopyMessageInputSchema`; session `copyText` port, Electron's clipboard in `wire.ts`).
       It is sender-guarded and strict, like the other `agent.*` procedures.
     - ~~A skill run's Retry resends the skill and its note.~~ Corrected in council round 1: a skill
       run's shown text is main's `skillEntryText` (the page URL, the target query and the note
       together), not the request that ran it, so resending it as the note changed the request and
       moved page data into the user's note. A skill run has no Retry. Keeping each run's request
       so it can be retried is out of scope.
     - Retry and the starters latch: a double press sends once.
     - The bubble is `MessageContent` with `from="user"` in the vendored `message.tsx`; there is no
       separate `bubble` file.
6. **Tool calls as a trace.** Each call is one row: a status icon (spinner while running, check when
   done, cross on error, slash when denied), then a title built from `toolCardModel`. The title
   reads "Reading …", "Read …", "Failed to read …" or "Denied …".
   - The "Third-party" chip stays on MCP rows.
   - A row with input or output folds open to an Input `CodeBlock` and an Output `CodeBlock`. The
     output's header keeps `AGENT_UNTRUSTED_OUTPUT_LABEL`.
   - Rows are joined by a 1px connector line.
   - `data-testid`s (`agent-tool-card`, `agent-tool-status`, `agent-tool-input`,
     `agent-tool-output`, `agent-tool-untrusted`) and `data-status`/`data-tool` stay on the row, so
     the e2e suite keeps its hooks.
   - **Outcome (Lane A):** the vendored `tool.tsx` holds `Trace`, `Tool`, `ToolHeader` and
     `ToolContent`; the Input and Output blocks are `CodeBlock`s the caller draws, so upstream's
     `ToolInput` and `ToolOutput` are not copied. The status word stays in `agent-tool-status` as
     visually hidden text beside the icon. The fence's utilities can make neither keyframes nor group
     selectors, so the running icon's spin and the chevron's turn are two `agent.css` rules keyed
     on `data-slot`, `data-icon` and Base UI's `data-panel-open`. The spin stops under reduced
     motion.
7. **A2UI surfaces inline.** A `show_surface` row reads "Drew a card" and folds only its input. The
   card itself (`AgentSurface`, still lazy and behind its error boundary) is drawn in the reply
   after the text, not inside the row.
   - The surface's Card, Queue, Badge and Suggestion controls are restyled to the panel's new
     radii and borders. Their behaviour stays as `agent-surfaces.feature.md` specifies: label-only
     pills, latch, re-enable on a refused send.
   - The empty chat's starter prompts use the same `Suggestion` control.
8. **Approval as Confirmation.** `AgentApprovalCard` is redrawn as a Confirmation: an icon and a
   title, the facts as a `<dl>` (Page, Opens, Asked by), and the code or exact input in a
   `CodeBlock`. The answers are Deny (ghost), Allow always and Allow once (primary). Arming, the
   queued note, the code-more note and every test id stay.
9. **The message box is a PromptInput.** One bordered box holds, from top to bottom:
   - **Attachment chips** (globe icon, title, origin, detach). Same actions and test ids.
   - **The skill form**, when a skill is chosen: its description and inputs, unchanged.
   - **The textarea.** Enter sends; Shift+Enter adds a line.
   - **A toolbar**, left to right:
     - Attach (`+`): opens today's tab list.
     - The **Skill menu**: the search field sits inside it, replacing the separate search field
       and `<select>`.
     - The **Model menu**: the route's catalogue models, grouped by provider. It calls
       `agentActions.setModel`.
     - The **Effort menu**: `AgentReasoningView.levels`. It calls `agentActions.setReasoningEffort`.
     - The **Context** ring and percent (`AgentContextMeter`'s data).
     - **Send / Stop**: round, Stop while the chat runs.
   - The Model and Effort menus are disabled while a turn runs. They show the same values as
     Settings because they write the same settings.
10. **Setup and empty states.** The setup checklist is a `Card` holding `Item` rows, with an ok or
    warn dot per row and "Open agent settings". The empty chat shows the mark, "Ask about this
    page", the hint text and the attach hint, then starter `Suggestion`s. The starter labels are
    fixed strings in `agent-panel.spec.ts`.
11. **Test ids and words stay; baselines are redone.**
    - Every `data-testid` the e2e suite uses keeps its name, and new ones are added in
      `agent-panel.spec.ts`.
    - Visual baselines for the agent states are regenerated from CI's Linux render, never from a
      local one (see `frost-screenshot-baseline`).
    - The size guard on the chrome's entry bundle must still pass. If it fails, the Markdown
      renderer moves to a lazy chunk.
    - **Council round 1:** there is no size guard (Task 0), and the entry script grew 23%. The
      Markdown renderer and its parser are now a lazy chunk (`AgentChat.tsx`): a reply shows as
      plain text until it has loaded. Base UI stays in the entry bundle; moving it is not in scope.

## Tasks

- [x] **Task 0: contract (lead).**
  - Add this plan and the mockup.
  - Spec changes:
    - `agent-panel.feature.md`: the Inert text rule, Markdown scenarios, trace rows, the
      toolbar menus, Copy and Retry.
    - `agent-panel.spec.ts`: new test ids, starter suggestions, trace verbs.
  - Base UI CSP probe (Decision 2).
  - Move the Tailwind fence (Decision 3).
  - Vendor the base controls: `input-group`, `item`, `code-block` (plain, without Shiki), and
    `dropdown-menu` or frost's menu.
- [x] **Lane A: the message flow.**
  - `markdown.tsx` with unit tests for every allowlisted node and every refused one.
  - Vendored `message`, `bubble`, `trace` / `tool` and `confirmation`.
  - Rework `AgentChat.tsx`, `AgentToolCard.tsx`, `AgentApprovalCard.tsx` and the inline placement
    and restyle of `AgentSurface.tsx`.
  - Setup and empty states, and the MessageFooter.
  - Also: `agent.copyMessage` (Decision 5's outcome), notices for the Markdown parser's 47 bundled
    packages (read from the renderer build's source map), and the e2e `agent-markdown-reply`.
  - Entry bundle after Lane A: script 1,443,924 B (Task 0: 1,290,086 B; Collapsible and the
    Markdown parser), stylesheet 253,289 B (Task 0: 250,393 B).
- [x] **Lane B: the message box.**
  - Vendored `prompt-input`, `attachment`, `model-selector` and `context`.
  - Rework `AgentComposer.tsx` and `AgentContextMeter.tsx`, plus the panel footer in
    `AgentPanel.tsx`.
  - Outcome: `prompt-input`, `attachments` and `context` are vendored. `model-selector` is not,
    because upstream is cmdk inside Radix's Dialog (Decision 2 refuses both). The Model and Effort
    menus are the vendored Base UI `dropdown-menu`, and the Skill menu is the vendored `popover`,
    because a menu's type-ahead would take over its search field.
  - The attach menu (today's labelled group of buttons) now opens inside the box, above the chips,
    instead of floating over the chat.
  - The context ring sits in the toolbar. `agent-context` is the group, `agent-context-meter` keeps
    `data-level`, and `agent-context-meter-text` is the full line (screen-reader text and the title).
  - A refused Model or Effort choice says "That choice could not be saved." under the box
    (`agent-toolbar-message`). Otherwise the hint line (`AGENT_TOOLBAR_WORDS.hint`) is there.
  - Without a model to choose (ChatGPT before its account lists one), the Model and Effort menus are
    not drawn.
  - Entry bundle after Lane B: script 1,588,736 B (Base UI's Menu and Popover, with Floating UI),
    stylesheet 253,777 B.
- [x] **Task 9: integrate.**
  - Run the full e2e suite on all three OSes and fix it.
  - Delete agent CSS that is no longer used.
  - Regenerate visual baselines from CI's Linux run.
  - Update `third-party-notices.ts`.
  - Outcome: 56 `agent.css` rules (and one selector from a list) that no component applies any
    more are deleted. `agent-styles-are-delimited` and `agent-focus-shows-the-ring` now check the
    vendored `CodeBlock` and `Button`, which took over the wrapping and the focus outline.
  - Lane B's CI screenshots showed two faults, fixed before the baselines:
    - The message field was in the browser's monospace (no preflight). The box's fields and the
      Skill menu's search now take `--text-body`.
    - The toolbar wrapped Send onto a row of its own. The menus now wrap among themselves, and the
      ring and Send keep the end of the last row. The Effort button says "Effort: Auto".
  - The six agent captures (`agent-empty`, `agent-conversation`, `agent-surface`, light and dark)
    are the actuals of Linux run 47164290800. No other capture changed.
  - The notices list every package in the renderer bundle (checked against its source map).
  - Entry bundle at the end: script 1,588,923 B, stylesheet 248,122 B (Task 0: 1,290,086 B and
    250,393 B).

## Council round 1 (2026-12-03)

Claude Opus 5.5 5/10, GPT-6.2 Sol 6/10, Gemini 4 Neon 6/10, on `6e718f3c`. Fixed:

- a deeply nested reply crashed the chrome (Decision 4, Nesting);
- folded trace rows stayed visible: with no preflight, `ToolContent`'s `flex` beat the browser's
  `[hidden]` rule, so `agent.css` hides any vendored part Base UI marks `hidden`, and an e2e checks
  visibility, not the attribute;
- skill Retry (Decision 5);
- the Model, Effort, Skill and Attach menus stayed usable when a turn started from elsewhere: they
  close, and a pick made while disabled writes nothing;
- the Attach menu sat before its button in tab order: opened from the button it takes focus, and
  Escape on the menu or the button returns focus to the field (the Skill button while a skill is
  picked);
- links (Decision 4, Links);
- the idle message box took the disabled fill because Send is disabled when empty: the box is
  muted only while a turn runs;
- the caret now ends the last paragraph, "Copied" is announced, the Skill search clears on close,
  the CSP checks cover every Base UI part (Decision 2), the Markdown chunk is lazy (Decision 11),
  and unused CSS and vendored exports are gone.

Declined as scope: a bundle-size guard, lazy-loading Base UI, and keeping each skill run's request
for Retry.

## Council round 2 (2026-12-03)

GPT-6.2 Sol 7/10, Claude Opus 5.5 8/10, Gemini 4 Neon 8/10, on `981db7de`. Fixed:

- the nesting check missed markers indented four or more columns under a list item (a slow parse,
  not a crash): it counts markers at any indent (a tab to the next stop), ends lines at a lone carriage
  return too, skips lines inside a top-level code fence, and ignores deep indentation before ordinary
  text;
- a Markdown chunk that fails to load leaves the reply as plain text;
- the send latch is released when the chat, its last message or its error changes (a chat at its
  display limit keeps its count), and holds between two presses React has not drawn in between;
- the Attach menu's focus request belongs to the opening from its button: closing the menu, a chat
  switch or a turn clears it, so a later `@` never moves focus out of the field;
- the list follows a reply to its end once its Markdown draws;
- the Base UI guard also catches a bare `import`, and the e2e counts stylesheets while the parts are
  open;
- a Model or Effort menu that goes away while open (no models, or no effort for the model) is closed,
  and one menu's close never closes the other;
- the `[hidden]` rule is scoped to the panel, a caret past the depth bound still shows, and the
  Markdown boundary no longer uses a sentinel string.

## Council round 3 (2026-12-03)

GPT-6.2 Sol 8/10, Claude Opus 5.5 8/10, Gemini 4 Neon 8/10, on `f64a5628`; no blockers. Fixed:

- the nesting check skipped lines after a fence the parser does not read as a top-level code block (a
  list item's indented fence, or one inside an HTML block): only a first-column fence opens one, none
  is trusted after a line that could start an HTML block, and only spaces or tabs may follow a closing
  fence;
- an empty list item (its marker ends the line) counts as a container;
- a send's late answer frees only its own latch, not a newer chat's;
- a reply whose Markdown chunk fails to load keeps its streaming caret.

## Council round 4 (2026-12-03)

GPT-6.2 Sol 9/10, Claude Opus 5.5 8/10, Gemini 4 Neon 8/10, on `b7305931`; no blockers. Fixed:

- a GFM footnote definition (`[^label]:`, its label read with escapes as the parser reads it) nests
  like a quote and now counts as a container (round 5: an escaped `]` in the label);
- the indent bound counts spaces and tabs anywhere in a line's container prefix, not only before its
  first marker (`> ` then a deeply indented list item).

## Council rounds 5 and 6 (2026-12-03)

Round 5 (Opus and Gemini, on `18ee4ca1`): Claude Opus 5.5 8/10, Gemini 4 Neon 8/10; both found the
escaped-label footnote case noted above. Round 6 (on `640e2186`): Claude Opus 5.5 9/10, Gemini 4
Neon 9/10, no findings; with GPT-6.2 Sol's 9/10 from round 4, all three approve.

## Out of scope

- The Reasoning line (#69).
- Sources, Inline Citation, Plan, Queue in chat, Checkpoint, Branch, Terminal, File Tree and Test
  Results.
- Editing a sent message.
- Feedback buttons (thumbs up and down).
- Interleaving text and tool calls by stream order.
- The Chats, Settings, Grants, Skills and MCP views.
