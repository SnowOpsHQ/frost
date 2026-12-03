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
- **A tool, not a text protocol.** In a chat that runs no skill the model may call `show_surface`
  with A2UI components (protocol v1.0, a2ui.org) and a data model. The model's text is never parsed
  for UI, and the runtime carries no A2UI code.
- **A small catalog, one level.** `Column` (the root, id `root`), `MetricTile`, `IssueList`,
  `Suggestion`; no functions, images, links or Markdown. One root; every other component is its
  child, named once; no id is used twice.
- **Label only.** A suggestion has a label and nothing else. Pressing it sends the label as the
  user's next message through the ordinary send path, so a press carries no authority. The label is
  a literal (`isSuggestionLabel`), drawn whole, and sent character for character.
- **Refused, never cut.** Every shown string is safe text within a bound and not empty; ids and
  data keys match `SURFACE_KEY_PATTERN`, and a binding names one top-level key. The tool's strict input
  schema stops a bad call in the runtime (no `tool.invoke`, no card) and again in main
  (`invalid-input`); main's check (`checkSurface`) answers `{ shown: false, refused }` for a surface
  whose shape or bindings do not hold, or whose resolved view is over its bound.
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
- `refused-by-the-schema`: an unknown component, an unknown property, a `@call`, a fifth suggestion,
  a 25th component, a nested path, a binding in a label, an unsafe or padded label, an id or key
  outside `SURFACE_KEY_PATTERN`, a reserved key (`__proto__`), a root with no child, an empty text and an input over `maxChars`
  are refused; the fixtures parse; the JSON Schema has no `$ref`.
- `label-is-what-is-sent`: `isSuggestionLabel` holds for exactly the labels the schema admits; an
  80-character label is admitted whole.

## Scenarios: main's check (`apps/desktop/src/main/agent/__tests__/surface-check.test.ts`)
- `fixture-resolves`: `SURFACE_FIXTURE_INPUT` resolves to `surfaceFixtureView(id)`.
- `one-level-only`: no root, a root that is not a `Column`, a nested `Column`, an id used twice, a
  child named twice, an orphan, `root` as a child and a dangling child are refused with a reason.
- `refused-by-the-check`: a missing binding, a binding to an inherited name, a binding of the
  wrong kind and one that resolves to an empty string are refused with a reason; called with a value the schema would stop, the check refuses it and does not throw.
- `view-is-bounded`: lists sharing one binding that resolve past `maxViewChars` are refused;
  whatever the check accepts, `AgentSurfaceViewSchema` reads back.
- `turn-shows-few-surfaces` (`approvals.test.ts`): a turn's surface past `maxSurfacesPerTurn`
  answers `shown: false`; a new turn starts the count again.
- `surfaces-are-a2ui`: the fixture and every accepted case, as `surfaceMessages`, pass A2UI's SDK
  (strict) over the catalog; what the SDK refuses, frost refuses.

## Scenarios: the tool and the broker (`approvals.test.ts`, `approvals-policy.test.ts`, runtime and proxy tests)
- `surface-never-asks`: `show_surface` is answered `shown: true` with the read switch off, on a
  private page and with no page in the tab; the runner is never called; a chat whose allowed tools
  leave it out is refused as any tool is.
- `refused-call-posts-nothing`: a call the schema refuses never posts `tool.invoke` from the
  runtime, and main answers `invalid-input` to one that arrives anyway.
- `schema-goes-out-on-every-route`: the tool's schema is in the request on each provider route and
  passes main's proxy check; it has no `$ref`, and the keywords it uses are pinned.

## Scenarios: the session and stored chats (`session.test.ts`, `chat-record.test.ts`)
- `card-draws-what-the-broker-checked`: an accepted call's card carries exactly the broker's view,
  whichever of the announcement and the broker's answer comes first; a refused call's card has
  none; an announcement whose input differs from the invoked one draws the invoked one.
- `stored-surface-is-rechecked`: a stored surface is read back; a tampered one is dropped while its
  card and entry stay, and the chat is not exact; a surface on another tool's card or a card that
  is not `done` is dropped; a chat saved and restored through the session draws the same view;
  the largest entry (every card and preview at its cap, `maxSurfacesPerTurn` views at
  `maxViewChars`) fits `STORED_CHAT_ROW_MAX_CHARS`.

## Scenarios: the panel (`apps/desktop/src/renderer/components/agent/__tests__/`)
- `surface-draws-the-view`: `surfaceFixtureView(id)` is drawn with its metric, issues and
  suggestions; markup in a value stays text.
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
  card shows the metric, the issues and a suggestion; the CSP reports nothing.
- `surface-data-is-text`: markup in a bound value is shown as text; no element is made.
- `suggestion-sends-its-label`: a press adds a user message equal to the label and starts a turn;
  the suggestion is then disabled.
- `a-press-grants-nothing`: the turn a press starts asks for an approval-gated action; the approval
  card appears as for a typed message.
- `refused-surface-draws-nothing`: a dangling child answers `shown: false` with a reason; the card
  draws no surface.
- `long-words-stay-in-the-card`: text with no place to break, at each field's bound and in the
  panel at its smallest width, wraps inside the card; nothing spills past the panel.
