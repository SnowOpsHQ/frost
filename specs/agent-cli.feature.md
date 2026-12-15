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
  text. A failed launch has a fixed, actionable error. No fallback or raw diagnostics.
- **Scenario: cli-lifecycle** — Stop, abort, teardown, runtime failure, turn end and timeout cancel
  the pending CLI call. Late results are ignored. All host request budgets still apply.
- **Scenario: cli-chat-only** — AI checks have no configured model while a CLI is selected.
  A check can never trigger the launcher.
