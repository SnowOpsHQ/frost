import type { CliRoute } from '@app/specs/agent-tools.spec';
import { createCliLauncher, type CliLauncher } from './launcher';
import { nodeCliDeps } from './node';

// Main's local CLI launcher (acceptance `specs/agent-cli-launcher.feature.md`). The model proxy
// calls `runCli` for a user-started turn on a CLI route and owns its deadline through `signal`;
// Agent Settings asks `cliAvailable`, which never starts a process.

export { CLI_ARGS } from './commands';
export { CLI_FAILURE_CODES, CLI_LAUNCHER_LIMITS, CliFailure, cliFailureMessage, type CliFailureCode } from './failure';
export { createCliLauncher, type CliLauncher, type CliLauncherDeps } from './launcher';

let launcher: CliLauncher | null = null;
const defaultLauncher = (): CliLauncher => (launcher ??= createCliLauncher(nodeCliDeps()));

/** Complete any pending grace periods synchronously on app quit. */
export function finishPendingCliStops(): void {
  launcher?.finishPendingStops();
}

/** Whether the route's executable is installed (looked up, never started). */
export async function cliAvailable(route: CliRoute): Promise<boolean> {
  return defaultLauncher().cliAvailable(route);
}

/** Runs one model step; resolves with the plain final assistant text or rejects with a `CliFailure`. */
export async function runCli(route: CliRoute, prompt: string, signal: AbortSignal): Promise<string> {
  return defaultLauncher().runCli(route, prompt, signal);
}
