# Agent surfaces (A2UI) Implementation Plan

> **For agentic workers:** implement task-by-task, spec first, then red, then green, one conventional
> commit per task. Two lanes run in parallel on the lead's contract commit (Task 0) and touch disjoint
> files; the lead integrates. Steps use checkbox (`- [ ]`) syntax for tracking.

## Compact JSON for Agent Result Cards

The model calls `show_surface` with an ordered `items` array. A metric supplies `label` and
`value` as displayed strings with optional `caption` and `tone`. A list supplies `issues` and an
optional `heading`. A suggestion supplies just `suggest`. Each issue keeps its named fields.
The runtime and main check this compact input. Main creates the A2UI v1.0 `Column` and assigns
`c0`, `c1`, … in display order. The 8,000-character budget covers the tool arguments. The
12,000-character budget still covers the resolved view. The Agent Panel draws the same checked
view, including in existing chats whose IDs predate this change.

This supersedes the model-written component graph and bindings in the original plan below.
The four-component catalog, SDK conformance tests, broker permissions and label-only suggestions
still apply. See `specs/agent-surfaces.feature.md` for the current contract.

## Original implementation plan

**Where this comes from:** the spike of 2026-12-01 (worktree `spike-a2ui`, branch
`spike/a2ui-agent-surfaces`, uncommitted): `specs/agent-surfaces.spec.ts`,
`apps/desktop/src/main/agent/surface-check.ts`,
`apps/desktop/src/renderer/components/agent/AgentSurface.tsx`,
`apps/desktop/e2e/zz-a2ui-spike.e2e.ts`. It proved the path end to end with the scripted model. It is
reference only: this plan replaces its loose input schema, its renderer-side SDK use, its
hand-written views and its button.

**Spec sources:** A2UI v1.0 (`a2ui.org`; its SDK `@a2ui/web_core` 0.15.0 is used in tests only); AI Elements
(`github.com/vercel/ai-elements` at `ca8be60`, Apache-2.0) and shadcn/ui
(`github.com/shadcn-ui/ui` at `c1ead5c`, MIT).

**Council** (Claude Opus 5.5, GPT-6.2 Sol, Gemini 4 Neon; four rounds on 2026-12-01): round 1 scored
7, 7 and 6; round 2 scored 8, 8 and 8; round 3 scored 9, 9 and 9 (Opus ready); round 4 scored 10 and
10 (Sol and Gemini ready). This is the plan all three signed off.

## Decisions (made by the lead; recorded here)

1. **A tool, not a text protocol.** The model calls `show_surface` (A2UI components and a data
   model). Tool calls already travel runtime → main → panel, are bounded, and are checked by main.
   The model's text stream is never parsed for UI, and the locked-down runtime carries no A2UI code
   (only the tool's description and input schema).
2. **The catalog is frost's, and small.** Four components: `Column` (the root), `MetricTile`
   (label, value, caption, tone), `IssueList` (heading, issues), `Suggestion` (label). No functions,
   images, links, Markdown or text fields.
3. **One level.** A surface is exactly one `Column` with the id `root`, whose children are the
   other components, each named once. No nested `Column`, no id used by two components, no
   component named twice, none left out, `root` never a child. So the drawn tree has at most
   `maxComponents` nodes, whatever the model writes (A2UI's own SDK allows a child shared by two
   parents).
4. **Label only.** `Suggestion` has a `label` and no action, name or context. Pressing it sends the
   label through the ordinary send path (`agent.send`): the same turn, limits and approvals as
   typing it. Main cannot tell a press from typing, so a press carries no authority. The label is a
   literal string in the input and a plain `string` in the catalog (never a binding): 1 to 80
   characters, safe text (`isSafeInputText`), no leading or trailing space and no run of spaces, so
   what is drawn equals what is sent character for character. The pill wraps: it is never
   truncated, clipped or transformed. At most 4 suggestions per surface.
5. **Every shown string is safe text.** Labels, values, captions, headings, issue titles and
   details, and data values all pass `isSafeInputText` and a length bound in the input schema. Over
   a bound the call is refused, never cut. A text that is given is not empty, literal or bound (a
   binding that resolves to `""` is refused), and the root has at least one child, so no blank tile
   or empty card is drawn. Component ids and data keys match `SURFACE_KEY_PATTERN`
   (`[A-Za-z0-9_-]`, 1 to 32 characters) and are never `__proto__`, `constructor` or `prototype`
   (the protocol's `FORBIDDEN_JSON_KEYS` already refuses those in any tool input; the schema says
   so itself). A binding's path is `/` and one such key: no `/` or `~` in a key, so a JSON Pointer
   reading and frost's own lookup (`Object.hasOwn` on the data) name the same value.
6. **Where a bad call stops, and what the model sees.**
   - *The input schema* (`specs/agent-surfaces.schema.ts`, strict Zod, not recursive) is the tool's
     input schema. The AI SDK checks it in the runtime: a call that breaks it (an unknown component
     or property, a `@call`, a fifth suggestion, an unsafe label) never posts `tool.invoke` and
     makes no card; the model gets the SDK's invalid-input error. Main re-parses every `tool.invoke`
     with the same schema (`reparse`) and answers `invalid-input`.
   - *Main's check* (`checkSurface`) then runs on the parsed input: the shape of Decision 3, and
     every binding resolved against the data and of the right kind (a text binding names a string
     or a number, an issues binding a list of issues; top-level `/key` paths only). What it resolves
     to must itself pass `AgentSurfaceViewSchema`, which bounds the view as JSON text
     (`maxViewChars`): two lists bound to the same data cannot grow a view past what a stored chat
     reads back. A turn shows at most `maxSurfacesPerTurn` (4) surfaces: the broker counts them
     per turn and refuses the next, so one stored entry (up to 384 tool cards) holds at most 48,000
     characters of surfaces and stays inside `STORED_CHAT_ROW_MAX_CHARS` with every preview at its
     cap. A failure answers `{ shown: false, refused: <reason> }` as the tool's output, so the
     model can correct it. `checkSurface` also runs the input schema itself first, so it is
     safe on any value.
7. **Never asks, and is not a page tool.** `show_surface` is `read` risk and reads nothing. The
   broker answers it as soon as it has parsed it, in its own branch in `approvals.ts` (after
   `reparse`, before `decide()`; `invokeTimeAnswer` is unchanged): no approval with the read switch
   off, on a private page, or with no page in the tab; no runner call. The tool must still be
   allowed for the chat (a skill that does not list it does not offer it, and the broker refuses it
   as for any tool). `agent-approvals.spec.ts` and `agent-approvals.feature.md` record the
   exception, and the settings line that says "Every tool asks before it runs." (read tools off)
   is reworded so it stays true: drawing a card neither reads a page nor acts on one.
8. **One verdict, from the broker.** The broker checks once and keeps the resolved surface with the
   call's activity. The session sets `card.surface` only from that, for that chat, call id and tool
   name, when the broker answered `shown: true`. The runtime's `chat.tool-call` announcement never
   makes a surface.
9. **The panel draws a resolved view.** `AgentSurfaceView` is plain data with every binding already
   resolved: `{ surfaceId, items }`, each item a metric, an issue list or a suggestion with literal
   strings. The renderer imports no A2UI package and no Zod.
10. **Stored with the chat, checked again when read.** `chat-record.ts` stores the resolved view on
    the card. On read it is decoded on its own (`AgentSurfaceViewSchema`: the same bounds and
    safe-text rules), kept only on a `show_surface` card whose status is `done`; a view that fails
    is dropped, the card and its entry are kept, and the chat is marked not exact so the next save
    repairs it. Chat export is unchanged (the card's input preview).
11. **shadcn AI components draw it, on Signal tokens.** The views are AI Elements components, copied
    into the repo as shadcn intends (`apps/desktop/src/renderer/components/ai-elements/`, with the
    shadcn/ui primitives they need under `components/ui/`): `Suggestion` for suggestions, the
    `Queue` item family for the issue list, shadcn/ui `Card` and `Badge` for the metric tile and the
    severity. Each file records its upstream path, commit and licence and what was changed. Changes
    frost needs: no Radix (`ScrollArea` injects a `<style>` element, which the CSP and Trusted Types
    refuse; no `asChild`/Slot, no `Collapsible`), frost's own icons instead of `lucide-react`, the
    `tw:` prefix, a wrapping suggestion pill, no `style` prop.
12. **Tailwind, fenced in.** The components need Tailwind. It is added for the surface chunk only
    (probed 2026-12-01: the chrome's own stylesheet is byte-identical, and the CSP reports nothing):
    - a stylesheet imported only by the lazily loaded surface module, built by `@tailwindcss/vite`;
    - `theme(reference)` and `@theme inline`, so no custom property is declared on `:root`
      (`tokens.css` stays the one place) and every theme colour is `var(<Signal token>)`;
    - no preflight; `source(none)` plus `@source` for the vendored folders and the surface module;
    - the `tw` prefix (`tw:flex`), so no utility can collide with a frost class; `cn()` uses
      `extendTailwindMerge({ prefix: 'tw' })`;
    - guards (unit tests): theme values are Signal tokens; vendored files use no palette colour
      (`red-600`), no arbitrary colour, no `style` prop, no `dangerouslySetInnerHTML`, and never a
      graphics-only colour (`--ok`) as text; the type sizes equal the spec's small and body rows;
    - the house rules for states, which the existing stylesheet guards cannot see in generated
      utilities: a control shows focus with an outline (the suggestion pill uses
      `tw:focus-visible:outline-*`, never shadcn's `ring`, which is a box-shadow and vanishes in
      forced colours), has an edge in forced colours, and dims its text when disabled. A guard
      reads the vendored class strings for these. `design-tokens.test.ts` says how it treats the
      `.tw.css` source (which of its guards parse it, which exempt it, and why).
13. **A2UI's SDK proves the format; it does not ship.** After the strict input schema and main's
    check, the SDK's strict check (`MessageProcessor` with `STRICT_VALIDATION`) could only repeat a
    refusal already made, at the cost of about 336 KB in main, a second Zod and a pre-1.0 runtime
    dependency. So `@a2ui/web_core` is a devDependency: a unit test feeds the fixture and every
    accepted case through `surfaceMessages` into the SDK over frost's catalog (they are real A2UI
    v1.0), and checks that what the SDK refuses (an unknown component, an unknown property, a
    `@call`, a dangling child) frost refuses too. A guard: no source outside tests imports `@a2ui/`;
    integration checks the built bundles hold no `@a2ui` and no `lit-html` (the SDK's React
    renderer and its `v1_0` entry point import Lit, which creates a Trusted Types policy when it
    loads and so cannot run under frost's CSP).
14. **A failure cannot blank the chrome.** The surface module is loaded on demand behind an error
    boundary: a failed load or a throwing view shows "This card could not be drawn." in the card.
15. **Clean-room.** CONTRIBUTING's rule is about other products' code and UI. AI Elements and
    shadcn/ui are open-source component sources published to be copied, under licences compatible
    with AGPL-3.0; the owner asked for them. CONTRIBUTING gets one sentence saying so, and the
    third-party notices list them.
16. **The model is told once.** One line in the system prompt (no digits) says when to use
    `show_surface`. No built-in skill's tool list changes: a skill narrows tools on purpose, so a
    skill run draws no card until its owner adds the tool. That is the owner's call, not this PR's.

## Non-goals (this PR)
- Streaming a surface while the model writes it; updating a surface after it is shown.
- A2UI actions, functions, two-way bindings, nesting, or any component beyond the four.
- Re-skinning the rest of the agent panel with AI Elements.
- Surfaces in skill runs, or from MCP servers.
- A live-model run (no key in CI). The scripted model proves the path. The provider request tests
  prove what frost sends on each route and that main's proxy passes it; that each provider accepts
  the schema is not proven here. To keep that likely, the schema uses no `$ref` and no recursion.
  A list of components needs keywords the catalogue's flat tools do not send (`items`, `anyOf`,
  `const`, `minItems`, `maxItems`); a test pins the exact set the wire schema uses, so another one
  is a deliberate change.

## Contract (Task 0, the lead; green on its own; both lanes build on this commit)

- [x] `specs/agent-surfaces.spec.ts` (Zod-free; it imports only `isSafeInputText` from
  `./agent-tools.spec`, as `agent-approvals.spec.ts` does): `AGENT_SURFACE_CATALOG_ID`,
  `AGENT_SURFACE_COMPONENTS`, `AGENT_SURFACE_CATALOG` (A2UI catalog JSON; `Suggestion.label` a plain
  string), `AGENT_SURFACE_LIMITS` (`maxComponents` 24, `maxChars` 8000, `maxViewChars` 12000,
  `maxSurfacesPerTurn` 4,
  `maxIssues` 12, `maxSuggestions` 4, `maxTextChars` 240, `maxLabelChars` 80, `maxKeyChars` 32),
  `SURFACE_KEY_PATTERN`, `METRIC_TONES`,
  `ISSUE_SEVERITIES`, `ISSUE_SEVERITY_LABELS`, the resolved view (`AgentSurfaceView`,
  `AgentSurfaceItem`, `SurfaceIssue`), `isSuggestionLabel(text)`, `surfaceMessages(...)`,
  `SURFACE_FIXTURE_INPUT` (a valid `show_surface` input) and `surfaceFixtureView(surfaceId)` (what
  it resolves to), `SURFACE_NOT_DRAWN_MESSAGE`, `SURFACE_TEST_IDS`.
- [x] `specs/agent-surfaces.feature.md`: the acceptance scenarios below, by name.
- [x] `specs/agent-session.spec.ts`: `AgentToolCardView.surface?: AgentSurfaceView`.
- [x] Dependencies, in one commit so the lanes never touch the lockfile:
  `class-variance-authority`, `clsx`, `tailwind-merge`; dev: `tailwindcss`, `@tailwindcss/vite`,
  `@a2ui/web_core` 0.15.0 (exact; tests only).

The tool's name is **not** in Task 0: adding it without its definition, runner case and fixtures
turns the tool catalogue's tests red. Lane A adds them together.

## Lane A: main and runtime (`specs/*.schema.ts`, `specs/agent-tools.spec.ts`, `specs/agent-approvals.spec.ts`, `specs/agent-approvals.feature.md`, `specs/agent-protocol.schema.ts`, `packages/ai-skills`, `apps/agent-runtime`, `apps/desktop/src/main/agent`)

- [x] **A1 schemas.** `specs/agent-surfaces.schema.ts` (Zod): `ShowSurfaceInputSchema` and
  `AgentSurfaceViewSchema`. `maxChars` is measured on the input's JSON text, as a refine on the
  whole input (the per-field caps add up to more): the AI SDK enforces it in the runtime, but the
  JSON Schema the model reads cannot say it, so the tool's description states the limits in words.
  `AgentSurfaceViewSchema` bounds the view's JSON text the same way (`maxViewChars`). Tests: each
  component accepts its fields and refuses an unknown key; a label with a bidi character, a blank
  or padded label, a fifth suggestion, a 25th component, 8001 characters, a nested path and a
  binding in a label, an id or data key outside `SURFACE_KEY_PATTERN` (`a/b`, `a~0`), the reserved
  keys `__proto__`, `constructor` and `prototype`, a root with no child and an empty text are
  refused; the fixtures parse; a view over `maxViewChars` is refused;
  `z.toJSONSchema` of the input schema has no `$ref`.
- [x] **A2 the tool.** `show_surface` in `specs/agent-tools.spec.ts` (`read`, grantable, label
  "Show a result card"); `showSurfaceTool` in `packages/ai-skills/src/tools.ts`; `runner.ts`'s
  exhaustive switch answers `unavailable` for it (the broker never runs it); the
  `AGENT_PROTOCOL_VERSION` bump with its test; fixtures in `approvals-policy.test.ts`
  (`display-limit-fits-every-catalogue-input`); `approvals.test.ts`'s `read-tool-runs` leaves it
  out of the tools that reach the runner. Runtime test: a call the schema refuses never posts
  `tool.invoke`. Provider request tests (`proxy-rules.test.ts`): the tool's schema goes out on each
  of the four routes and passes main's proxy check (`checkModelRequestBody`); the wire schema has
  no `$ref`, and the set of JSON Schema keywords it uses is pinned.
- [x] **A3 main's check.** `apps/desktop/src/main/agent/surface-check.ts`: `checkSurface(id, input)`
  → `{ ok: true, surface } | { ok: false, reason }`; never throws; runs the input schema first and
  `AgentSurfaceViewSchema` last. Tests: the fixture resolves to `surfaceFixtureView(id)`; no root,
  a root that is not a `Column`, a nested `Column`, an id used twice, a child named twice (a
  2-level diamond), an orphan, `root` as a child, a dangling child, a missing binding, a binding of
  the wrong kind, a binding that resolves to an empty string, a binding to an inherited name
  (`toString`, with no such data key), lists sharing one binding that resolve past `maxViewChars`;
  and, called directly
  with values the schema would stop, an unknown component, an unknown property and a `@call`. The
  conformance test of Decision 13 (`@a2ui/web_core`, a devDependency, imported by this test only),
  and Lane A's half of its guard: no source outside a test under `apps/desktop/src/main`,
  `apps/agent-runtime/src`, `packages/*/src` or `specs` imports `@a2ui/`.
- [x] **A4 the broker.** The `show_surface` branch of Decision 7, keeping the resolved surface on
  the call's activity. Tests: answered `shown: true` or `shown: false` with a reason; no approval
  with the read switch off, on a private page, with no page; zero runner calls; a chat whose
  allowed tools leave it out is refused as any tool is; the fifth surface of a turn answers
  `shown: false`, and a new turn starts the count again. `ToolActivity` gains the resolved surface
  (its type, and `activity()`'s mapping); `agent-approvals.feature.md` gains the decision and the
  scenario.
- [x] **A5 the card.** `session.ts` sets `card.surface` from the broker's activity only
  (Decision 8), in both places a card learns from the broker: where the card is made on
  `chat.tool-call` (it reads the activity) and in `onActivity` (which today copies only status and
  code). `cardView` passes it on; `entrySize` counts it; `entrySnapshot` (which builds each stored
  card field by field) carries it. Tests: an accepted call's card carries exactly the broker's
  view, whichever of the announcement and the broker's answer comes first; a refused call's card
  has none; an announcement whose input differs from the invoked one draws the invoked one.
- [x] **A6 stored chats.** Decision 10 in `chat-record.ts`: the row schema (a strict object) reads
  `surface` as `unknown`, the decoder checks it on its own, and a dropped view sets `exact` to
  false itself (`decodeRows` works `exact` out from row counts today, which a dropped view leaves
  equal). Tests: a stored surface is read back; a
  tampered one is dropped while its card and entry stay, and the chat is not exact; a surface on a
  card of another tool or a card that is not `done` is dropped; and through the session, a chat
  with a shown surface is saved, the session is rebuilt from the store, and the card draws the
  same view; an entry of the largest size (every card and preview at its cap, `maxSurfacesPerTurn`
  views at `maxViewChars`) fits `STORED_CHAT_ROW_MAX_CHARS` and is read back exact.
- [x] **A7 system prompt.** One line, no digits; update the prompt's pinned tests.

## Lane B: renderer (`apps/desktop/src/renderer`, `apps/desktop/vite.renderer.config.ts`, `apps/desktop/src/__tests__/design-tokens.test.ts`, `specs/design-tokens.spec.ts`)

- [x] **B1 Tailwind, fenced.** `@tailwindcss/vite` in the renderer config; `agent-surface.tw.css`
  as in Decision 12, with its guards.
- [x] **B2 vendored components.** `components/ui/{button,badge,card}.tsx`, `lib/cn.ts`
  (`extendTailwindMerge({ prefix: 'tw' })`, with a test that prefixed conflicts merge),
  `components/ai-elements/{suggestion,queue}.tsx`, adapted per Decision 11, with headers; the
  guards of Decision 12, the state rules included (focus as an outline, a forced-colours edge,
  dimmed text when disabled).
- [x] **B3 the surface.** `AgentSurface.tsx` (default export, loaded on demand): draws an
  `AgentSurfaceView` with the B2 components, every value a React text child, `SURFACE_TEST_IDS`. A
  press latches the surface's suggestions at once and calls `onPress(label)`, which answers
  whether a turn started: they stay disabled if it did, and are released if the send was refused
  (`busy`, no key, not entitled), so a refused press never leaves a dead card. Component tests
  (jsdom): draws `surfaceFixtureView(id)`; markup in a value stays text; two rapid presses call
  `onPress` once; a refused send re-enables the suggestions; a disabled surface's suggestions do
  nothing; an 80-character label is drawn whole.
- [x] **B4 the card and the chat.** `AgentToolCard` draws `card.surface` when the call is `done`,
  behind `Suspense` and an error boundary (`SURFACE_NOT_DRAWN_MESSAGE`), and hides the output block
  for a shown surface. `AgentPanel` passes the app-wide `state.running` to `AgentChat`, which
  enables a surface's suggestions only while no turn runs anywhere and no user message follows the
  surface, and sends the label with `agentActions.send`, passing its result back to the surface.
  Component tests. `AgentSettings.tsx`'s read-tools-off line is reworded per Decision 7 (with its
  test).
- [x] **B5 no A2UI in the renderer.** A guard: no renderer source imports `@a2ui/`. (Lane A's
  half of Decision 13's guard covers main, the runtime and the packages.)

## Integration (the lead, after both lanes)

- [x] Merge the lanes; lint, unit tests, build; the built main bundle, runtime bundle and renderer
  assets hold no `@a2ui` and no `lit-html`; the chrome's entry stylesheet holds no `tw:` rule.
- [x] `apps/desktop/e2e/agent-surfaces.e2e.ts`: the scenarios marked e2e.
- [x] One visual state (light and dark, at the panel's narrow width, with an 80-character
  suggestion) for a shown surface; baselines from Linux CI.
- [x] `third-party-notices.ts`: the new bundled packages in `NOTICE_PACKAGES` and a block for the
  vendored AI Elements and shadcn/ui sources; regenerate `THIRD_PARTY_NOTICES`.
- [x] The CONTRIBUTING sentence, README status, this plan's as-built notes.

## Acceptance (`specs/agent-surfaces.feature.md`)

- `surface-draws-in-the-panel` (e2e, a chat with no skill): the scripted model calls
  `show_surface`; the card shows the metric, the issues and a suggestion; the CSP reports nothing.
- `surface-data-is-text` (e2e): markup in a bound value is shown as text; no element is made.
- `suggestion-sends-its-label` (e2e): a press adds a user message equal to the label and starts a
  turn; the suggestion is then disabled.
- `a-press-grants-nothing` (e2e): the turn a press starts asks for an approval-gated action
  (`navigate`); the approval card appears as for a typed message.
- `suggestions-rest-while-running` (unit): disabled while any chat runs, after a user message, and
  after a press that started a turn; released after a press whose send was refused.
- `refused-by-the-check` (e2e + unit): a dangling child, a child named twice and a missing binding
  each answer `shown: false` with a reason; the card draws no surface.
- `refused-by-the-schema` (unit): an unknown component, an unknown property, a `@call`, a fifth
  suggestion and an unsafe or padded label never post `tool.invoke` from the runtime, and main
  answers `invalid-input` to one that arrives anyway.
- `one-level-only` (unit): Decision 3's refusals.
- `view-is-bounded` (unit): lists sharing one binding that resolve past `maxViewChars` answer
  `shown: false`; whatever `checkSurface` accepts, `AgentSurfaceViewSchema` reads back.
- `turn-shows-few-surfaces` (unit): a turn's fifth surface is refused and a new turn starts the
  count again; the largest entry fits a stored row.
- `surfaces-are-a2ui` (unit): Decision 13's conformance test.
- `label-is-what-is-sent` (unit + the visual state): an 80-character label is drawn whole and sent
  as is.
- `surface-never-asks` (unit): Decision 7's three cases; zero runner calls; a skill that does not
  allow the tool does not get it; the settings line stays true.
- `card-draws-what-the-broker-checked` (unit): Decision 8, in both orders.
- `stored-surface-is-rechecked` (unit): Decision 10, and the session's save and restore.
- `a-broken-surface-keeps-the-chrome` (unit): a throwing view shows the not-drawn message.
- `tailwind-stays-fenced` (unit): Decision 12's guards, the state rules included.
- `no-a2ui-ships` (unit, integration): Decisions 9 and 13.
- `schema-goes-out-on-every-route` (unit): A2's provider request tests.

## Risks
- web_core is pre-1.0 (0.15.0 pinned exactly; 0.17.0 came out on 2026-12-01). It runs in tests
  only, so an upgrade is a devDependency bump proven by the conformance test.
- The renderer gains the vendored components and a small stylesheet; main and the runtime gain
  only frost's own code.
- Page text can put words in a suggestion's label, which the user may then send as their own
  message. That is the cost of "label only": what is drawn is exactly what is sent, a press grants
  nothing, and approvals still apply to whatever the next turn does.
- Vendored components drift from upstream; the headers record the commit to diff against.

## As built (2026-12-01)

Every task above is done. Where the code differs from the text of the plan:

- **The catalog has a file of its own.** `AGENT_SURFACE_CATALOG_ID`, `AGENT_SURFACE_CATALOG` and
  `surfaceMessages` are in `specs/agent-surfaces-catalog.spec.ts`, not in `agent-surfaces.spec.ts`
  (the Contract lists them there). In the shared spec file the catalog's top-level calls kept it in
  the chrome's entry bundle. Only the conformance test reads the new file, and the guards of
  Decision 13 refuse an import of it from anything that ships, as they refuse `@a2ui/`.
- **The guard's roots are wider** than A3 says: all of `apps/desktop/src` (not only `src/main`),
  `apps/agent-runtime/src`, every `packages/*/src` and `specs`.
- **A surface needs two components.** `ShowSurfaceInputSchema` asks for the root and at least one
  other component, so a root alone stops in the runtime (no `tool.invoke`, no card). The end-to-end
  refusal therefore sends a root that names a missing child beside a real tile, which the schema
  admits and main's check refuses.
- **The end-to-end refusal has its own name.** Acceptance calls it `refused-by-the-check`
  (e2e + unit); the e2e test is `refused-surface-draws-nothing`, and the unit test keeps
  `refused-by-the-check`.
- **CONTRIBUTING has a paragraph**, not one sentence, on when copying a component source is allowed.
- **The settings line** for reading tools off now reads "Reading tools ask first."
- **The notices test checks the vendored files too:** the list in `third-party-notices.ts` must
  match the two folders and each file's header (upstream path, commit, licence).

Sizes, measured on the built app: the surface chunk is 35,525 B of JavaScript and 3,536 B of CSS,
loaded the first time a card is drawn; the chrome's entry stylesheet holds no `tw:` rule; the main
bundle grew by about 9.6 KB; no bundle holds `@a2ui`, `lit-html` or the catalog's id.

Not proven here, as the Non-goals say: a run against a live model. The scripted model proves the
path, and the provider request tests prove what goes out on each route.
