# Feature: Agent Chat via installed CLIs

Plan [Local CLI routes](../docs/plans/agent-cli-routes.md). Companion specs cover the launcher,
runtime adapter and Agent Settings.

- **Scenario: cli-route-contract** — `claude-code`, `antigravity` and `pi` each accept only their
  own `<route>/default` model, mapping to `default` and Auto reasoning. No key slot or HTTP
  destination. Settings and the existing validated Agent Settings IPC preserve valid pairs and
  reject cross-route ids. The gateway remains the default.
- **Scenario: cli-session** — Agent Settings lists the selected CLI's one model. A turn requires a
  local executable, never a frost key or ChatGPT sign-in. A missing program gives setup guidance.
  The existing entitlement, tools and history boundaries apply unchanged.
- **Scenario: cli-proxy** — Only a user-started turn on that same route can invoke its launcher.
  Over the existing bounded proxy channel the internal address is `app://agent-cli/<route>` with
  POST, no headers and JSON containing only `model` ("default") and `prompt` (nonempty text).
  This address is a message discriminator only. Main never fetches it. A successful reply is UTF-8
  text. A failed launch has a fixed, actionable error. An oversized reply preserves the
  `too-large` error code. Missing programs, launch failures, program failures and unreadable
  responses use distinct fixed codes. No fallback or raw diagnostics.
- **Scenario: cli-lifecycle** — Stop, abort, teardown, runtime failure, turn end and timeout cancel
  the pending CLI call. Late results are ignored. All host request budgets still apply.
- **Scenario: cli-chat-only** — AI checks have no configured model while a CLI is selected.
  A check can never trigger the launcher.
- **Scenario: cli-antigravity-consent** — Ask in a main-owned native dialog before each new
  Antigravity turn. The program can expose its own tools even with a restricted custom agent.
  Explain the information it receives and the risk of actions outside frost's approvals.
  Cancel is the default. A refusal, no dialog or dialog failure launches nothing and adds
  nothing to history. Consent covers only that message and its tool round trips.
- **Scenario: cli-turn-binding** — Main remembers which CLI, if any, it started a chat on.
  A CLI turn is exclusive, with at most one launcher request in flight. Requests for a different
  route, requests after Stop and extra request fields cannot run a program. Changing Agent Settings
  during startup cannot redirect a message. A CLI turn cannot send a follow-up via an HTTP route.
- **Scenario: cli-integration** — With a fake local launcher, each route answers through the real
  runtime and keeps chat history. Tool requests wait for the Approval Card as usual. Denial is sent
  back to the model without running the tool. No connected account or network is needed for tests.
- **Scenario: cli-desktop-round-trip** — In the built desktop app on POSIX, choose each installed
  CLI in Agent Settings and send a message through the Agent Composer. Only the selected program's
  response appears. Test programs on an isolated PATH stand in for the three CLIs. No API key,
  scripted runtime or provider is involved. Cancelling Antigravity leaves the draft intact, and
  a new send asks again. Switching back to the gateway restores its key fields.
