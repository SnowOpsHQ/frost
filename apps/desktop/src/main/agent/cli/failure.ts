import { CLI_EXECUTABLES, type CliRoute } from '@app/specs/agent-tools.spec';

// The launcher's caps and its only error (acceptance `specs/agent-cli-launcher.feature.md`,
// Errors). A rejection carries a fixed code and a fixed message naming the program: never the
// CLI's stderr, stdout, exit code, the executable's path, the environment or the prompt.

export const CLI_LAUNCHER_LIMITS = {
  /**
   * The prompt written to stdin (UTF-8 bytes). Claude Code refuses piped stdin over 10 MB; this
   * stays under that with room for Antigravity's one-line JSON envelope.
   */
  maxPromptBytes: 9 * 1024 * 1024,
  /** Everything read from stdout (bytes); more stops the process (`too-large`). */
  maxStdoutBytes: 8 * 1024 * 1024,
  /** Bound the first Antigravity event separately, before disclosing the prompt. */
  maxStartupBytes: 64 * 1024,
  startupTimeoutMs: 30_000,
  /** From `SIGTERM` to the process group until `SIGKILL`. */
  stopGraceMs: 3_000,
} as const;

export const CLI_FAILURE_CODES = ['not-found', 'spawn-failed', 'failed', 'bad-output', 'too-large', 'aborted', 'bad-input', 'timeout'] as const;
export type CliFailureCode = (typeof CLI_FAILURE_CODES)[number];

/** The fixed, actionable text for a failure (printable ASCII; names only the executable). */
export function cliFailureMessage(code: CliFailureCode, route: CliRoute): string {
  const program = `\`${CLI_EXECUTABLES[route] ?? 'cli'}\``;
  switch (code) {
    case 'not-found':
      return `${program} was not found. Install it, sign in with it once in a terminal, then try again.`;
    case 'spawn-failed':
      return `${program} could not be started. Check that it is installed correctly, then try again.`;
    case 'failed':
      return `${program} did not return a reply. Check that it is signed in and has quota left, then try again.`;
    case 'bad-output':
      return `${program} returned a reply frost could not read. Check that it is up to date, then try again.`;
    case 'too-large':
      return `The request or the reply from ${program} was too large.`;
    case 'aborted':
      return `The call to ${program} was stopped.`;
    case 'timeout':
      return `${program} took too long to answer.`;
    case 'bad-input':
      return `There was nothing to send to ${program}.`;
  }
}

export class CliFailure extends Error {
  override readonly name = 'CliFailure';
  constructor(
    readonly code: CliFailureCode,
    readonly route: CliRoute,
  ) {
    super(cliFailureMessage(code, route));
  }
}
