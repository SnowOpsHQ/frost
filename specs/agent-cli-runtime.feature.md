# Feature: Agent runtime adapter for local CLI routes

Plan [Local CLI routes](../docs/plans/agent-cli-routes.md); contract
[Agent Chat via installed CLIs](agent-cli.feature.md). Spec: `specs/agent-tools.spec.ts`
(`CLI_ROUTES`, `isCliRoute`, `cliModelId`, `cliRequestUrl`, `routeModelId`, `HTTP_MODEL_ROUTES`),
`specs/agent-protocol.schema.ts` (`chat.start`, `fetch.*`). Package: `apps/agent-runtime`
(`cli-model.ts`, `provider.ts`, `chat.ts`, `runtime.ts`). Each scenario maps to one named test in
`apps/agent-runtime/src/__tests__/cli-model.test.ts`.

## Decisions
- **One request per model step, over the proxied fetch only.** `createModel` gives a CLI route its
  own `LanguageModelV4` (`createCliModel`). Each step is one `POST cliRequestUrl(route)` through the
  runtime's proxied fetch, with no headers and the JSON body `{"model":"default","prompt":<text>}`
  (exactly those two keys), carrying the step's `AbortSignal`. The adapter has no network, process
  or credential of its own; the address is a message discriminator main never fetches. Main answers
  a 2xx with the CLI's final assistant reply as UTF-8 text, or a `fetch.error`.
- **The prompt is the whole step as text.** The adapter writes one prompt from the AI SDK call:
  fixed frost framing (answer as the assistant, do not use the CLI's own tools), main's system
  prompt, the step's tools (name, description, JSON Schema input) and the reply format, then the
  history as one JSON object per line, oldest first: `user` text, `assistant` text and its tool
  calls (`id`, `name`, `input`), and `tool` results (`id`, `name`, and `result`, or `error` for a
  failed, denied or unanswered call). JSON lines keep message text from forging a section or a
  turn. Tool results are marked untrusted data. Reasoning, files and provider-executed parts are
  left out. With `toolChoice: none`, or no tools, the prompt offers no tool and no reply format.
- **One strict, explicit tool request.** A reply asks for one frost tool only when, with leading
  and trailing white space removed, it is exactly
  `<frost-tool-call>{"name":"<tool>","input":{…}}</frost-tool-call>` (white space allowed inside
  the tags), where the JSON is an object with exactly `name` (a nonempty string) and `input` (a JSON
  object). That step yields one tool call (`cli-call-<uuid>`) and finishes `tool-calls`. The AI SDK
  then does what it does for every route: it checks the name against the offered tools and the input
  against the tool's schema, and main's broker approves, runs or refuses the call; a refused or
  invalid call reaches the next step as an error result.
- **Malformed requests run nothing.** A reply that contains `<frost-tool-call` but is not exactly one
  request (prose around it, two requests, a code fence, JSON that does not parse, other keys, an
  input that is not an object) fails the step with `CliReplyError`: nothing is invoked and the turn
  ends with a fixed message. Any other reply is the step's plain text answer (finish `stop`).
- **No usage, no retries, no reasoning, no checks.** A CLI step reports no token counts. A CLI turn
  sends no output cap or provider option and is never retried (`maxRetries: 0`). The runtime never
  builds a model for an AI check on a CLI route (the protocol already refuses one).
- **Actionable failures, never diagnostics.** A failed CLI step answers `chat.error` with a fixed
  sentence naming the program and its command (`CLI_EXECUTABLES`): install and sign-in guidance for a
  failed launch or reply (`network`, a non-2xx answer, anything unknown), and short sentences for
  `refused`, `timeout`, `too-large`, `aborted`, `invalid-request` and a malformed tool request. Never
  main's message, a status text, a stack or CLI output.

## Scenarios
- **Scenario: cli-model-request-shape** — for each CLI route, `createModel(route, '<route>/default')`
  sends one `fetch.request`: `POST`, `cliRequestUrl(route)`, no headers, body exactly
  `{ model: 'default', prompt }` with a nonempty prompt. Another model id, and a CLI id on another
  route, throw `ModelNotAllowedError` before anything is posted.
- **Scenario: cli-prompt-encoding** — the prompt holds the system prompt, every offered tool's name,
  description and input schema, the reply format, and the history as JSON lines (user, assistant
  with its call, tool result and failed result) in order; text that imitates a header or a turn
  stays inside its JSON string.
- **Scenario: cli-plain-text** — a plain reply streams as the turn's text and finishes `stop` after
  one request, with no usage counts.
- **Scenario: cli-tool-round-trip** — a real `runChat` turn over a fake main: the reply's tool
  request becomes `chat.tool-call` and `tool.invoke`, main's result is in the second prompt, and the
  second reply finishes the turn with two `chat.step`s.
- **Scenario: cli-tool-denied** — a call main answers `denied` reaches the next prompt as an error
  result; the turn goes on to the CLI's text answer.
- **Scenario: cli-tool-not-allowed** — a well-formed request for a tool not offered in the step, or
  with input its schema refuses, is never invoked; the AI SDK's error result reaches the next prompt
  and the turn goes on.
- **Scenario: cli-tool-malformed** — each malformed request (prose around it, two requests, a code
  fence, bad JSON, extra keys, non-object input) invokes nothing and ends the turn with the fixed
  malformed-request message after one request.
- **Scenario: cli-errors-actionable** — each `fetch.error` code and a non-2xx answer give the fixed
  sentence for the route's program, with one request (no retry), and never main's message.
  A missing program, a failed launch, a failed turn and an unreadable response lead to distinct
  installation, startup, sign-in or version guidance.
- **Scenario: cli-abort** — Stop while the CLI request is pending posts `fetch.abort` for it, the turn
  finishes `aborted`, and a late answer is ignored.
- **Scenario: cli-no-checks** — a `check.start` naming a CLI route is dropped by the protocol and
  never builds a model or posts a request.
