# Feature: Local CLI launcher (main process)

Plan [Local CLI routes](../docs/plans/agent-cli-routes.md); behavioral detail in
[CLI launcher](../docs/plans/agent-cli-launcher.md). Parent spec [`agent-cli.feature.md`](agent-cli.feature.md).
Routes and executable names: `CLI_ROUTES`, `CLI_EXECUTABLES` in `agent-tools.spec.ts`. Code:
`apps/desktop/src/main/agent/cli/`. Each scenario names the test that checks it.

`cliAvailable(route)` answers whether the route's executable
is installed and never starts it. `runCli(route, prompt, signal)` runs one model step and resolves
with the plain final assistant text, or rejects with a `CliFailure`. The main proxy owns the
deadline and passes the abort signal. The launcher never reads a credential, runs a login or
falls back to another route.

## Finding the program
- Scenario: only the fixed executable name (`claude`, `agy`, `pi`) is looked up, in the absolute
  folders of main's `PATH` and then a fixed list of per-user install folders (`~/.local/bin` on
  every platform; `/opt/homebrew/bin` and `/usr/local/bin` on macOS). Empty and relative `PATH`
  entries are skipped. The match must be a regular, executable file. On Windows only `.exe`
  counts, because `.cmd` and `.bat` need a shell. → `cli-resolve-absolute-executable`
- Scenario: `cliAvailable` resolves the executable without starting any process
  → `cli-available-never-launches`
- Scenario: a missing executable makes `runCli` reject `not-found` without starting anything
  → `cli-run-not-found`

## Fixed commands
- Scenario: each route's argument list is a fixed constant. No prompt, user data, path or setting
  from the renderer, page or runtime reaches argv. → `cli-fixed-argv`
  - `claude-code`: print mode with JSON output, no session persistence, safe mode (no CLAUDE.md,
    skills, plugins, user hooks or MCP servers), no built-in tools, strict MCP config with none listed,
    slash commands off, permission prompts denied, Chrome off.
  - `antigravity`: `stream-json` input and output, a dedicated `frost-chat` agent, slash commands
    off, terminal sandbox on, and session deny rules for file, command, URL and MCP actions.
  - `pi`: print mode with text output, no session, no tools, extensions, MCP, skills, prompt
    templates, themes or context files, project-local files ignored, offline startup.
- Scenario: only Antigravity receives a workspace agent file. It disables default components,
  requests no tools and turns command execution off. Before sending the prompt, require a valid
  first `init` event naming `frost-chat` and `request-review` within 30 seconds. Reject unexpected
  startup data and never write the prompt on failure, timeout or abort. The list of tools may
  still include built-ins, hence the per-turn confirmation in `cli-antigravity-consent`.
  → `cli-antigravity-startup`
- Scenario: a signed-out Antigravity can emit a `result` with status `ERROR` before `init`.
  Withhold the prompt and return `failed` so the user gets sign-in guidance. Never pass
  the program's diagnostics to the chat. → `cli-antigravity-startup-error`
- Scenario: after startup, Antigravity's stream must make progress within the proxy's idle
  timeout. Claude Code and Pi return a single final reply, so only the total deadline applies
  to them. → `cli-antigravity-idle`
- Scenario: the prompt goes only to stdin, which is then closed. Claude Code and Pi read plain
  text; Antigravity reads one `{"event":"user","message":{"content":…}}` line.
  → `cli-prompt-on-stdin`
- Scenario: an empty prompt, or one over `CLI_LAUNCHER_LIMITS.maxPromptBytes`, is refused before
  anything starts → `cli-prompt-bounds`
- Scenario: the process starts without a shell, hidden on Windows, in its own process group on
  POSIX, with stderr discarded → `cli-spawn-options`

## Environment and working directory
- Scenario: the child uses the same absolute search folders as detection, including the macOS
  install folders so script interpreters can be found from Finder → `cli-child-path`
- Scenario: the launcher supplies the filtered `PATH` from detection. The environment allowlist
  keeps locale, home and account names, XDG folders and the session bus, proxy and CA
  settings, Windows system folders, and the route's own config folder variable
  (`CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR`). No API key, token, `NODE_OPTIONS`,
  `ELECTRON_RUN_AS_NODE` or other inherited variable passes. `TMPDIR`/`TEMP`/`TMP` point at the
  run's private folder; colour and update checks are off. → `cli-minimal-env`
- Scenario: each run gets a new private working directory, empty apart from the fixed agent
  definition for Antigravity. The launcher removes the directory
  after the process ends, on success and on failure → `cli-private-cwd`

## Reply
- Scenario: a broken output stream or invalid UTF-8 rejects `bad-output` without returning a
  partial reply or exposing the stream error → `cli-unreadable-stdout`
- Scenario: removing trailing whitespace takes linear time even for long runs of spaces in the
  middle of a reply → `cli-linear-reply`
- Scenario: the reply is the final assistant text with trailing whitespace removed: Claude Code's
  JSON `result` (`type` `result`, `subtype` `success`, `is_error` false); Antigravity's first
  `result` event with status `SUCCESS`; Pi's stdout. → `cli-parse-final-text`
- Scenario: a nonzero exit, an error result, an empty reply or unreadable output rejects
  `failed` or `bad-output` → `cli-parse-failures`
- Scenario: stdout over `CLI_LAUNCHER_LIMITS.maxStdoutBytes` stops the process and rejects
  `too-large` → `cli-bounded-stdout`

## Stop and cleanup
- Scenario: on app quit, immediately finish any pending POSIX group kills after the agent stops.
  Never schedule a second signal for a group already gone when its leader exited.
  → `cli-quit-cleanup`
- Scenario: if a descendant holds stdout open after the parent exits, allow a bounded drain
  period and then reject the incomplete reply and close the pipe → `cli-exit-drain`
- Scenario: an aborted signal (before or during the run) rejects `aborted` at once; the process
  group gets `SIGTERM`, then `SIGKILL` after `CLI_LAUNCHER_LIMITS.stopGraceMs`. On Windows the
  process tree is force-ended with the system `taskkill.exe` by absolute path.
  → `cli-abort-escalates`
- Scenario: after any end the process group is signalled so nothing the CLI started lingers, and
  output arriving after the call settled is ignored → `cli-settles-once`
- Scenario: a real child process (a fake CLI script, POSIX) answers through stdin and stdout.
  Its working and temporary directories share the same private parent even when the system
  temporary directory is a symlink. An abort kills a hanging process and its child → `cli-real-process`

## Errors
- Scenario: every rejection is a `CliFailure` with a fixed `code` and a fixed, actionable message
  naming the program. No stderr, exit code, path, environment or prompt text appears in it.
  → `cli-fixed-errors`
