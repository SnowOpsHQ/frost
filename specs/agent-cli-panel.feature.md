# Feature: Installed CLI routes in the Agent Panel

Plan [Local CLI routes](../docs/plans/agent-cli-routes.md); contract
[Agent Chat via installed CLIs](agent-cli.feature.md). Words and labels live in
`specs/agent-panel.spec.ts` (`AGENT_ROUTE_LABELS`, `AGENT_ROUTE_GROUP_LABELS`, `AGENT_CLI_MODEL_LABELS`,
`AGENT_CLI_WORDS`). The renderer adds no IPC: it reads `AgentSetupView` from `agent.watch` and
stores a choice with the existing `agent.setModel`.

Main reports a CLI route's `AgentSetupView` as: `ready` means the route's executable was found on
this computer (not that it is signed in or has allowance left), `allowedModels` is
`[cliModelId(route)]`, and the reasoning levels are Auto only.

- **Scenario: cli-route-options** — Agent Settings' route select lists the existing routes under
  "With a key or plan" and Claude Code, Antigravity and Pi under "With a program on this computer",
  by those names. The existing routes keep their labels and order.
- **Scenario: cli-route-picks-default-model** — Picking a CLI route stores it with
  `cliModelId(route)` (`<route>/default`) through `agent.setModel`, whatever model was selected.
  Picking an existing route from a CLI route stores that route's first catalogue model. Nothing is
  previewed. A refused store says "That choice could not be saved." as before.
- **Scenario: cli-model-label** — A CLI model id is named by its program ("Claude Code default")
  in the settings' model select, the composer's Model menu, the setup checklist and anywhere else
  a model id is labelled (AI checks' cost and "Checked by" lines). The model select has that one
  choice. The Reasoning select shows Auto, disabled, with the existing unavailable line.
- **Scenario: cli-account-guidance** — On a CLI route, Agent Settings' Model and route page shows a "Local program"
  section instead of the ChatGPT account section (keys have their own page). It says what to do outside frost
  (install the program and sign in to it there; for Claude Code, an eligible Claude subscription
  can be used), that the program is trusted local software outside the agent process isolation
  that receives the chat's messages and page data, that requests use the program's own account,
  model and allowance (frost keeps no key or sign-in for it) and that the program or its provider
  may keep its own history. No key field, keychain line or ChatGPT sign-in is shown there.
- **Scenario: cli-detection-wording** — With the program found, the section says it was found and
  that frost cannot tell whether it is signed in or has allowance left. Without it, the section
  names the executable and says to install it and sign in outside frost. Neither says the account
  is signed in or verified. Detection promises no diagnosis of a failed reply. Antigravity
  guidance warns that its own tools may run outside frost's approval system.
- **Scenario: cli-setup-checklist** — With a CLI route not ready, the empty chat's setup card lists
  the route, the model and the program (its not-found guidance), with no key, keychain or ChatGPT
  line. With it ready, the empty chat shows the usual starter prompts.
- **Scenario: cli-ai-checks-unavailable** — With a CLI route selected in the AI checks state,
  without needing a second agent state update, the AI checks Settings
  section's cost line and the AI judgment card's "no model" reason say that AI checks don't run on
  a local program and that another route is needed for them, instead of naming the program as the
  checks' model.
- **Scenario: model-setup-refreshes-no-model** — When switching from a route without a saved
  key to a local program, `aiChecks.watch` immediately reports the new selection even though
  both choices produce `no-model`. No check starts on the local program.
- **Scenario: cli-route-switching** — Switching between a CLI route and any other route repaints
  the Model and route page from main's answer: the ChatGPT account section and the Local program
  section each show only on their routes. The Keys page is there on every route.
