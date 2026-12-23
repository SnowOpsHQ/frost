# Feature: Agent surfaces (a card the agent draws in its panel)

Spec: `specs/agent-surfaces.spec.ts` (`AGENT_SURFACE_COMPONENTS`, `AGENT_SURFACE_LIMITS`,
`AgentSurfaceView`, `isSuggestionLabel`, `SURFACE_FIXTURE_INPUT`, `surfaceFixtureView`,
`SURFACE_NOT_DRAWN_MESSAGE`, `SURFACE_TEST_IDS`), `specs/agent-surfaces-catalog.spec.ts`
(`AGENT_SURFACE_CATALOG`, `surfaceMessages`; tests only),
`specs/agent-surfaces.schema.ts` (`ShowSurfaceInputSchema`, `AgentSurfaceViewSchema`),
`specs/agent-tools.spec.ts` (`show_surface`), `specs/agent-session.spec.ts`
(`AgentToolCardView.surface`). Plan: `docs/plans/agent-surfaces.md` (its decisions are numbered; the
lines below name them).
Code: `packages/ai-skills/src/tools.ts` (`showSurfaceTool`), `apps/desktop/src/main/agent/`
(`surface-check.ts`, `approvals.ts`, `session.ts`, `chat-record.ts`, `system-prompt.ts`),
`apps/desktop/src/renderer/components/agent/` (`AgentSurface.tsx`, `AgentToolCard.tsx`,
`AgentChat.tsx`), `apps/desktop/src/renderer/components/ai-elements/` and `components/ui/` (the
vendored shadcn AI components). Each line maps to one named test.

## Decisions
- **Compact tool arguments.** In ordinary chat, `show_surface` takes only `{ items: [...] }` with
  1–23 ordered items. A metric has literal text `label` and `value`, optional `caption` and `tone`.
  A list has `issues` and an optional `heading`. Each issue has `severity`, `title` and optional
  `detail`. A suggestion has only `suggest`, the next message. Mixed shapes and extra keys fail.
  The runtime passes the compact input unchanged. No reply text is parsed for UI.
- **Local A2UI expansion.** After validation main builds the A2UI v1.0 components in `expandSurface`.
  It assigns stable zero-based IDs `c0`, `c1`, … and supplies the root and all child references.
  No model-supplied IDs, component names, data model, paths or actions are accepted.
- **A small catalog, one level.** `Column` (the root, id `root`), `MetricTile`, `IssueList`,
  `Suggestion`; no functions, images, links or Markdown. One root; every other component is its
  child, named once; no id is used twice.
- **Label only.** A suggestion has a label and nothing else. Pressing it sends the label as the
  user's next message through the ordinary send path, so a press carries no authority. The label is
  a literal (`isSuggestionLabel`), drawn whole, and sent character for character.
- **Refused, never cut.** The safe-text and count limits apply to the compact items. `maxChars`
  counts compact JSON before expansion. Invalid input stops in the runtime (no `tool.invoke`, no
  card) and again in main (`invalid-input`). Main checks the generated graph and resolved view
  (`maxViewChars`) before drawing. Generated and stored IDs must match `SURFACE_KEY_PATTERN`.
- **Never asks, runs nothing.** The broker answers `show_surface` itself once it has parsed it: no
  approval, no page, no runner call. The tool must still be allowed for the chat.
- **The panel draws what the broker checked.** The card's surface is the broker's resolved view
  (`AgentSurfaceView`), never the runtime's announcement. It is stored with the chat and checked
  again when read.
- **Drawn in the reply** (plan `docs/plans/agent-ai-elements.md`, Decision 7). The call's trace row
  reads "Drew a card" and folds only its input; the card itself is drawn in the reply, after the
  text and in call order, still loaded on demand and behind its error boundary.
- **shadcn AI components, fenced.** The views are vendored AI Elements and shadcn/ui components on
  Signal tokens. Tailwind is built into the agent panel's stylesheet (`agent-panel.tw.css`, since the
  panel moved to AI Elements), with the `tw` prefix, no preflight and no token declared outside
  `tokens.css`; the surface module itself is still loaded on demand. A2UI's SDK runs in tests only.

## Scenarios: schemas (`packages/ai-skills/src/__tests__/agent-surfaces.test.ts`)
- `compact-card-input`: the fixture parses without changing its shape. The model sees only a
  strict array of the three item shapes. The tool description gives the limits and label behavior.
- `refused-by-the-schema`: refuse legacy graphs, bindings, ambiguous items, extra properties,
  actions, blank or unsafe text, padded suggestions, a fifth suggestion, a 24th item, more than
  12 issues in a list and inputs beyond `maxChars`. The JSON schema contains no references.
- `label-is-what-is-sent`: `isSuggestionLabel` holds for exactly the labels the schema admits; an
  80-character label is admitted whole.

## Scenarios: main's check (`apps/desktop/src/main/agent/__tests__/surface-check.test.ts`)
- `fixture-resolves`: `SURFACE_FIXTURE_INPUT` resolves to `surfaceFixtureView(id)`.
- `one-level-only`: the expanded graph has exactly one root, deterministic unique IDs, all and
  only its named children in order, including repeated and interleaved items.
- `refused-by-the-check`: malformed input, attempted A2UI overrides and invalid call IDs are
  refused without throwing.
- `view-is-bounded`: even an input exactly at `maxChars` may expand. Every accepted view is a
  fresh copy within `maxViewChars` and passes `AgentSurfaceViewSchema`.
- `turn-shows-few-surfaces` (`approvals.test.ts`): a compact input that resolves beyond
  `maxViewChars` returns `shown: false` without consuming a slot. After `maxSurfacesPerTurn`
  cards, the broker refuses the next one. A new turn starts the count again.
- `surfaces-are-a2ui`: the actual expanded components for each accepted case pass the strict
  A2UI SDK over the catalog. The tool refuses raw graphs, including ones the SDK would reject.

## Scenarios: the tool and the broker (`approvals.test.ts`, `approvals-policy.test.ts`, runtime and proxy tests)
- `surface-never-asks`: `show_surface` is answered `shown: true` with the read switch off, on a
  private page and with no page in the tab; the runner is never called; a chat whose allowed tools
  leave it out is refused as any tool is.
- `refused-call-posts-nothing`: a call the schema refuses never posts `tool.invoke` from the
  runtime, and main answers `invalid-input` to one that arrives anyway.
- `protocol-12-compact-surface`: runtime and main negotiate version 12 for the changed tool arguments.
  Both `chat.tool-call` and `tool.invoke` carry compact JSON.
- `schema-goes-out-on-every-route`: only the compact tool schema is in the request on each provider route and
  passes main's proxy check; it has no `$ref`, and the keywords it uses are pinned.

## Scenarios: the session and stored chats (`session.test.ts`, `chat-record.test.ts`)
- `card-draws-what-the-broker-checked`: an accepted call's card carries exactly the broker's view,
  whichever of the announcement and the broker's answer comes first; a refused call's card has
  none; an announcement whose input differs from the invoked one draws the invoked one.
- `stored-surface-is-rechecked`: stored views with older or generated IDs are read back unchanged.
  A tampered view is dropped while its card and entry stay, and the chat is marked inexact.
  A view is kept only on a `show_surface` card with status `done`. Restoring the chat through
  the session draws the same view. The largest entry (every card and preview at its cap,
  `maxSurfacesPerTurn` views at `maxViewChars`) fits `STORED_CHAT_ROW_MAX_CHARS`.

## Scenarios: the panel (`apps/desktop/src/renderer/components/agent/__tests__/`)
- `surface-draws-the-view`: `surfaceFixtureView(id)` is drawn with its metric, issues and
  suggestions; markup in a value stays text. A run of metrics and issue lists is one card of rows, each
  list's most serious issues first with a mark and the severity's word; suggestions are a list under "Ask next".
- `suggestions-rest-while-running`: suggestions are disabled while any chat runs, after a user
  message, and after a press that started a turn; two rapid presses send once; a press whose send
  was refused releases them.
- `a-broken-surface-keeps-the-chrome`: a view that throws shows `SURFACE_NOT_DRAWN_MESSAGE` in the
  card; the rest of the panel stays.
- `tailwind-stays-fenced`: the surface stylesheet declares nothing on `:root`, has no preflight and
  reads only Signal tokens; vendored files use the `tw` prefix, no palette or arbitrary colour, no
  `style` prop, no graphics-only colour as text; a control shows focus with an outline, keeps an
  edge in forced colours and dims its text when disabled.
- `no-a2ui-ships`: no source outside tests imports `@a2ui/`.

## Scenarios: end to end (`apps/desktop/e2e/agent-surfaces.e2e.ts`)
- `surface-draws-in-the-panel`: the scripted model calls `show_surface` in a chat with no skill; the
  card shows the metric, the issues and a suggestion; complete, the reply's closing sentence leads it and its
  steps line opens the words in the order they were written; the CSP reports nothing.
- `surface-data-is-text`: markup in an issue detail is shown as text; no element is made.
- `suggestion-sends-its-label`: a press adds a user message equal to the label and starts a turn;
  the suggestion is then disabled.
- `a-press-grants-nothing`: the turn a press starts asks for an approval-gated action; the approval
  card appears as for a typed message.
- `refused-surface-draws-nothing`: a compact call after the per-turn limit answers `shown: false`
  with a reason and draws no extra card.
- `long-words-stay-in-the-card`: text with no place to break, at each field's bound and in the
  panel at its smallest width, wraps inside the card; nothing spills past the panel.
