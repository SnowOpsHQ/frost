# Local CLI routes for Agent Chat

Agent Settings offers three opt-in routes alongside the existing model routes. Each uses the
installed program's own account and default model. The user installs and signs in to Claude Code
(`claude`, including their own eligible subscription), Antigravity (`agy`) or Pi (`pi`) outside
frost. The CLI remains responsible for authentication, billing, network access and any history it
keeps. frost never reads a CLI token, runs a login, forwards a frost key, or falls back to another
route. Existing defaults stay unchanged. A detected executable does not guarantee sign-in or quota.

Agent Settings shows the program logo beside the selected route. The Model field and the
Agent Composer identify the program's maker for a local default, since the program chooses the
underlying model. For AI Gateway the route stays Vercel while the model logo follows the
selected lab. The [logo specification](../../specs/agent-model-logos.feature.md) lists the
mappings. The desktop build bundles eight assets from [Lobe Icons](https://github.com/lobehub/lobe-icons)
so opening the Agent Panel never contacts an icon service.

A user-initiated turn can use the same history, skills, attached tabs and approved tools as other
routes. The runtime encodes one model step as text for the CLI. A structured request for a frost
tool goes through the usual runtime validation, main-process broker and approval UI. The CLI's own
coding tools are disabled or restricted with the provider's controls. The programs are trusted
local software outside the utility process isolation. Antigravity can still advertise native
tools, so main asks for confirmation before sending each message to it. The first version returns a complete reply
per step, with no token estimates from the CLI. AI checks must never start CLI processes.

Main validates the active turn and selected route, then runs a fixed executable without a shell,
using a private temporary working directory and the prompt on stdin. Stop, timeout, errors and
teardown release the child. No executable, argument, environment or directory is configurable by
the renderer, page or runtime. Raw diagnostics and secrets stay out of frost logs and chat.

Behavior references are the installed CLIs' help and the published documentation for
[Claude Code](https://code.claude.com/docs/en/legal-and-compliance),
[Antigravity](https://antigravity.google/docs/permissions/?tab=cli) and
[Pi](https://docs.pi.dev/latest/cli-integration).
