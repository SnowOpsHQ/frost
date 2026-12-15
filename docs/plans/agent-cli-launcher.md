# Local CLI launcher (main process)

Part of [Local CLI routes](agent-cli-routes.md). Acceptance:
[`specs/agent-cli-launcher.feature.md`](../../specs/agent-cli-launcher.feature.md). Code:
`apps/desktop/src/main/agent/cli/`.

This note records, in our own words, what we learned from each installed program's `--help` and
its public documentation. It is the reference for the fixed command lines. Versions checked on
2026-12-14 were Claude Code 2.1.346, Antigravity CLI 1.5.30 and Pi 1.10.0. No
provider was called and no credential was read while writing it.

## Interface

- `cliAvailable(route)` looks for the route's executable name (`CLI_EXECUTABLES`) in the absolute
  folders of main's `PATH`, then in `~/.local/bin` and, on macOS, `/opt/homebrew/bin` and
  `/usr/local/bin`. A desktop app started from the macOS Finder gets only the system folders on
  `PATH`, and these are where the three programs' own installers and Homebrew put them. It never
  starts the program, so it cannot tell whether the user is signed in or has quota.
- `runCli(route, prompt, signal)` runs one model step and resolves with the final assistant text.
  It rejects with `CliFailure` (`code` in `CLI_FAILURE_CODES`, a fixed message naming the program).
  The main proxy owns the deadline and aborts through `signal`.

## How each program runs

All three run once per call, without a shell. The prompt goes to stdin, which is then closed.
stderr goes to the null device, because it can contain account or diagnostic text.

### Claude Code (`claude`)

`claude --print` reads the prompt from stdin when no prompt argument is given. Its stdin limit is
10 MB. `--output-format json` prints one object when the run ends. A good reply has `type`
`result`, `subtype` `success`, `is_error` false and the text in `result`.

Controls used:
- `--safe-mode` turns off CLAUDE.md files, skills, installed plugins, user hooks, MCP servers,
  custom commands and agents. It keeps the user's normal sign-in. Organization policies and
  managed hooks may still apply.
- `--tools ''` removes every built-in tool. `--strict-mcp-config` with no `--mcp-config` loads no
  MCP server. `--disable-slash-commands` turns off skills and commands.
  `--permission-prompts none` denies anything that would wait for a person. `--no-chrome` turns off
  the browser integration.
- `--no-session-persistence` keeps the session off disk.
- `DISABLE_AUTOUPDATER=1` in the environment stops self-updates during a turn.

### Antigravity (`agy`)

The default text input format takes the prompt only as an argument, which the launcher never uses.
The only stdin form is `--input-format stream-json`, which requires `--output-format stream-json`.
stdin carries one line, `{"event":"user","message":{"content":"…"}}`. The process ends after the
turn once stdin is closed. The output is NDJSON: an `init` event, `step_update` events, then one
`result` event per turn. A good reply has `result.status` `SUCCESS` and the text in
`result.response`. `ERROR`, `CANCELED`, `INTERRUPTED`, `INVALID`, `WAITING` and `RUNNING` count
as failures. A prompt passed with `-p` together with stream-json input would be dropped, so the
launcher does not pass `-p`.

When authentication fails, the first event can instead be a `result` with status `ERROR`.
Stop without sending the prompt and offer the usual sign-in guidance. Ignore the diagnostic text.

Before a new turn, main asks in a native dialog whether to send the conversation and any page
data or tool results to Antigravity. Declining preserves the draft. Confirmation covers the
steps for that message only. The installed CLI can still advertise native tools, including
browser actions and web search. These are outside frost's approval system.

- `--agent frost-chat` loads a private [custom agent](https://antigravity.google/docs/subagents/?app=cli)
  that excludes default components, specifies an empty tool list and turns command execution
  off. The launcher waits for its [startup event](https://antigravity.google/docs/cli/headless/)
  to report that agent and the request-review permission mode before sending the prompt.
- `--settings` with a session-only JSON object (never saved) that denies `read_file(*)`,
  `write_file(*)`, `command(*)`, `read_url(*)`, `execute_url(*)`, `download_url(*)` and `mcp(*)`.
  Deny rules win over ask and allow rules. In headless mode, an action that needs approval is
  denied and the turn continues.
- `--sandbox` turns on the terminal sandbox. `--disable-slash-commands` turns off slash commands
  and skill expansion.
- There is no flag to skip saving the conversation. The CLI keeps it under its own data folder, as
  the parent plan allows ("any history it keeps").

### Pi (`pi`)

With piped stdin, Pi uses print mode and stdin becomes the prompt. `--print --mode text` writes
only the final assistant text to stdout. An `error` or `aborted` stop reason exits nonzero. A reply
cut off at the output limit (`length`) also exits nonzero, and the launcher treats that as a
failure.

Controls used:
- `--no-tools`, `--no-extensions`, `--no-mcp`, `--no-skills`, `--no-prompt-templates`,
  `--no-themes` and `--no-context-files` start Pi bare. `--no-approve` ignores project-local files.
- `--no-session` keeps the session off disk. `--offline` and `PI_OFFLINE=1` stop the startup
  version check and model-catalog refresh. `PI_SKIP_VERSION_CHECK=1` is also set.
- Pi's sign-in lives in `~/.pi/agent/auth.json`, or under `PI_CODING_AGENT_DIR`. The launcher
  passes that variable through when it is set.

## Environment

The environment is an allowlist. `PATH` uses the same absolute folders as executable detection,
so tools launched from Finder can find their interpreters. The other entries include locale and
time zone, the home folder from main, account names, XDG folders, the D-Bus session address
with `XDG_RUNTIME_DIR` for sign-in, proxy and CA-bundle settings, and the Windows
system and profile folders. It also contains the route's own config-folder variable
(`CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR`). `TMPDIR` (Windows: `TEMP` and `TMP`) points into the
run's private folder. `NO_COLOR=1` and `TERM=dumb` are set. Nothing else passes. That includes
every `*_API_KEY`, every token variable, `NODE_OPTIONS`, `ELECTRON_RUN_AS_NODE`, loader variables,
`DISPLAY` and `SSH_AUTH_SOCK`. So the CLI always uses the account it was signed in with, never a
key from frost or the user's shell.

## Working directory and cleanup

Each call creates `frost-cli-XXXX/` in the system temp folder with owner-only permissions. Inside
it are a `work/` folder (empty except for Antigravity's agent definition) and a `tmp/` folder.
The whole folder is removed after the
process closes, or after twice the grace period if an inherited pipe stays open. In that case
frost closes the pipe and discards any incomplete reply.

On POSIX the child leads its own process group. Every end of a call (success, failure, too much
output, abort) sends `SIGTERM` to the group. If the group still exists, frost sends `SIGKILL`
after `stopGraceMs`, or immediately when the app quits. This also stops
anything the CLI started, and lets stdout close when a leftover child still holds it. On Windows,
while the process is still running, the tree is force-ended with
`%SystemRoot%\System32\taskkill.exe /T /F` (absolute path). An exited process is never signalled,
because Windows may reuse its pid.

## Remaining assumptions

- The flags above are present in the checked versions. An older CLI that rejects one (for example
  Claude Code's `--safe-mode` or `--permission-prompts`) exits nonzero, and the call fails with
  `failed`. Nothing falls back to a looser command.
- On Windows, only `.exe` installs are found. npm's `.cmd` shims need a shell, so they are not
  used. This means `pi`, and npm installs of `claude`, are not available there unless an `.exe`
  is present.
- `--no-extensions` also turns off provider extensions for Pi. A user whose Pi account comes from
  an extension provider will see `failed`.
- Antigravity 1.5.30 still reported native tools at startup in a disposable profile, even with
  the custom agent selected. We have not verified which tools a signed-in model can invoke or
  how local settings affect permissions. Treat it as trusted software with its own privileges.
