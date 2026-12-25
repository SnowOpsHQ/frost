# Feature: Recognising the model in the Agent Panel

Agent Settings distinguishes the route from the model. The route logo identifies
the service or local program. The model logo identifies the lab for catalogue models,
or the maker of the selected program for a local default. A local program can choose
its own model. frost has no access to that choice.

| Route or model | Route logo | Model logo |
| --- | --- | --- |
| AI Gateway | Vercel | Anthropic, OpenAI, Google or xAI, by catalogue provider |
| Anthropic key | Anthropic | Anthropic |
| OpenAI key or ChatGPT plan | OpenAI | OpenAI |
| Claude Code | Claude | Anthropic |
| Antigravity | Antigravity | Google |
| Pi | Pi Agent | Pi Agent |

- **Scenario: agent-lab-logos** — The selected route and model each have a leading
  logo in Agent Settings. Changing a gateway model updates only the model logo.
  ChatGPT account display names have no effect on the logo. The selects keep their
  visible text, associated labels, option groups and native keyboard behaviour.
- **Scenario: agent-program-logos** — On switching programs, both selected logos
  follow the saved choice, even if the executable is missing. The empty, ready
  Agent Chat shows the program logo above the starter prompts when the page has no finished
  audit to show there (`agent-panel.feature.md`, Setup and empty). For other routes
  it shows the model lab. Agent Settings' first page draws both logos on the route's steps.
- **Scenario: agent-model-menu-logos** — The Agent Composer Model button and each
  option show their model logo beside the name. They update from main's selection.
  No model button or logo appears if there are no models to choose.
- **Scenario: agent-logo-toolbar-fit** — At the default Agent Panel width the
  default model logo and label fit alongside Effort on the same row after a
  reply, with Send visible and the context meter under the box. Narrower panels and longer
  labels may wrap.
- **Scenario: agent-and-tall-drawer** — even with the drawer open at the minimum
  window width, the default model, Effort and Send stay visible together under a short
  draft. The model keeps its logo and version and all controls retain their full names.
  Longer model names can still wrap.
- **Scenario: agent-logo-assets** — Only a fixed set of local images from the
  MIT-licensed `@lobehub/icons-static-svg` package can supply logos. No remote
  requests, injected SVG markup or inline styling. Logos use CSS content or
  masks on decorative spans so the Agent Panel keeps its no-image-element check
  for untrusted content. Monochrome logos follow the text colour. All are legible in
  light and dark themes and leave accessible names unchanged.
- **Scenario: agent-logo-files** — `AGENT_LOGO_FILES` lists the exact local assets.
  Only those eight package URLs may appear in the Agent Panel stylesheet. The
  existing guard still rejects remote URLs, other paths, imports and expressions.
