import { CLI_EXECUTABLES, isCliRoute, type CliRoute } from '@app/specs/agent-tools.spec';
import { AGENT_PROXY_LIMITS } from '@app/specs/agent-proxy.spec';
import { CLI_ARGS, antigravityStartup, cliStdin, parseCliReply } from './commands';
import { cliEnv } from './env';
import { CLI_LAUNCHER_LIMITS, CliFailure } from './failure';
import { cliSearchFolders, resolveCliExecutable } from './resolve';

// The launcher (acceptance `specs/agent-cli-launcher.feature.md`; detail in
// `docs/plans/agent-cli-launcher.md`). One call runs the route's fixed executable once: no shell,
// a fixed argument list, the prompt on stdin (then closed), an allowlisted environment, a
// private working directory, stdout bounded and stderr discarded. The caller's abort signal (main's
// proxy owns the deadline) stops it: `SIGTERM` to its process group, then `SIGKILL` after
// `stopGraceMs` (Windows: the tree force-ended with `taskkill`). Every end signals the group, so
// nothing the CLI started outlives the call, and removes the run's folder. A call settles once;
// anything after is ignored.

/** What `child_process.spawn` answers (the part used; tests pass fakes). */
export interface CliChild {
  readonly pid?: number | undefined;
  readonly stdin: {
    write(chunk: string): boolean;
    end(): void;
    on(event: 'error', listener: (error: unknown) => void): unknown;
  } | null;
  readonly stdout: {
    destroy(): void;
    on(event: 'data', listener: (chunk: Buffer) => void): unknown;
    on(event: 'error', listener: (error: unknown) => void): unknown;
  } | null;
  on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown;
  on(event: 'exit' | 'close', listener: (code: number | null, signal: string | null) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

export interface CliSpawnOptions {
  readonly cwd: string;
  readonly env: Record<string, string>;
  readonly stdio: readonly ['pipe', 'pipe', 'ignore'];
  readonly shell: false;
  readonly windowsHide: true;
  readonly detached: boolean;
}

export type CliSpawn = (command: string, args: readonly string[], options: CliSpawnOptions) => CliChild;

/** A run's private folder: `cwd` and `tmp` inside `root`, which is removed afterwards. */
export interface CliRunDir {
  readonly root: string;
  readonly cwd: string;
  readonly tmp: string;
}

export interface CliLauncherDeps {
  readonly spawn: CliSpawn;
  /** Whether `file` is a regular file this account may execute. */
  readonly isExecutable: (file: string) => Promise<boolean>;
  /** `PATH` as main has it. */
  readonly pathEnv: string;
  /** main's environment, read only through the allowlist. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The user's home folder. */
  readonly home: string;
  readonly platform: NodeJS.Platform;
  readonly makeRunDir: (route: CliRoute) => Promise<CliRunDir>;
  readonly removeDir: (dir: string) => Promise<void>;
  /** Signals a POSIX process group (`process.kill(-pid, signal)`). */
  readonly killGroup: (pid: number, signal: NodeJS.Signals) => void;
  /** Force-ends a Windows process tree. */
  readonly killTree: (pid: number) => void;
  /** Tests only: a shorter grace period. */
  readonly stopGraceMs?: number;
}

export interface CliLauncher {
  cliAvailable(route: CliRoute): Promise<boolean>;
  runCli(route: CliRoute, prompt: string, signal: AbortSignal): Promise<string>;
  /** Called after aborting all turns on quit, when grace timers may never fire. */
  finishPendingStops(): void;
}

export function createCliLauncher(deps: CliLauncherDeps): CliLauncher {
  const posix = deps.platform !== 'win32';
  const graceMs = deps.stopGraceMs ?? CLI_LAUNCHER_LIMITS.stopGraceMs;
  const pendingStops = new Set<() => void>();
  const folders = cliSearchFolders(deps);
  const resolve = (route: CliRoute) => resolveCliExecutable(CLI_EXECUTABLES[route], folders, deps.platform, deps.isExecutable);

  const removeQuietly = (dir: string) => {
    deps.removeDir(dir).catch(() => undefined);
  };

  function run(route: CliRoute, executable: string, dir: CliRunDir, prompt: string, signal: AbortSignal): Promise<string> {
    return new Promise<string>((resolvePromise, rejectPromise) => {
      let child: CliChild;
      try {
        child = deps.spawn(executable, CLI_ARGS[route], {
          cwd: dir.cwd,
          env: {
            ...cliEnv({ route, source: deps.env, platform: deps.platform, home: deps.home, tempDir: dir.tmp }),
            PATH: folders.join(posix ? ':' : ';'),
          },
          stdio: ['pipe', 'pipe', 'ignore'],
          shell: false,
          windowsHide: true,
          detached: posix,
        });
      } catch {
        removeQuietly(dir.root);
        rejectPromise(new CliFailure('spawn-failed', route));
        return;
      }

      let settled = false;
      let exited = false;
      let gone = false;
      let removed = false;
      let terminating = false;
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      let startupTimer: ReturnType<typeof setTimeout> | undefined;
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      let exitCode: number | null = null;
      let chunks: Buffer[] = [];
      let size = 0;

      const removeOnce = () => {
        if (removed) return;
        removed = true;
        clearTimeout(drainTimer);
        removeQuietly(dir.root);
      };

      const signalChild = (sig: NodeJS.Signals) => {
        if (exited) return;
        try {
          child.kill(sig);
        } catch {
          // Already gone.
        }
      };

      /** POSIX: the group, whether or not the leader has exited (its leftovers are still in it). */
      const signalGroup = (sig: NodeJS.Signals) => {
        if (typeof child.pid === 'number') {
          try {
            deps.killGroup(child.pid, sig);
            return true;
          } catch {
            // No such group any more: try the child itself.
          }
        }
        signalChild(sig);
        return !exited;
      };

      /** Stops the process and what it started, once; removes the folder once it has gone (or after a cap). */
      const terminate = () => {
        if (terminating) return;
        terminating = true;
        if (posix) {
          if (signalGroup('SIGTERM')) {
            const forceStop = () => {
              pendingStops.delete(forceStop);
              clearTimeout(kill);
              signalGroup('SIGKILL');
            };
            const kill = setTimeout(forceStop, graceMs);
            kill.unref();
            pendingStops.add(forceStop);
          }
        } else if (!exited) {
          // Windows has no process group to signal and an exited pid may be reused: only while it runs.
          if (typeof child.pid === 'number') {
            try {
              deps.killTree(child.pid);
            } catch {
              // Fall through to the child itself.
            }
          }
          signalChild('SIGKILL');
        }
        if (gone) removeOnce();
        else {
          drainTimer = setTimeout(() => {
            // A descendant can keep the pipe open even after the CLI exits.
            settle(() => rejectPromise(new CliFailure('bad-output', route)));
            child.stdout?.destroy();
            removeOnce();
          }, graceMs * 2);
          drainTimer.unref();
        }
      };

      const onAbort = () => settle(() => rejectPromise(new CliFailure('aborted', route)));

      function settle(finish: () => void) {
        if (settled) return;
        settled = true;
        clearTimeout(startupTimer);
        clearTimeout(idleTimer);
        signal.removeEventListener('abort', onAbort);
        chunks = [];
        size = 0;
        finish();
        terminate();
      }

      signal.addEventListener('abort', onAbort, { once: true });

      child.on('error', (error) => {
        gone = true;
        exited = true;
        settle(() => rejectPromise(new CliFailure(error?.code === 'ENOENT' ? 'not-found' : 'spawn-failed', route)));
        removeOnce();
      });
      child.on('exit', (code) => {
        exited = true;
        exitCode = code;
        // What the CLI left running may hold stdout open: stop it so `close` follows.
        terminate();
      });
      child.on('close', (code) => {
        exited = true;
        gone = true;
        if (exitCode === null) exitCode = code;
        if (!settled) {
          const output = chunks;
          settle(() => {
            if (exitCode !== 0 || startupTimer !== undefined) {
              rejectPromise(new CliFailure('failed', route));
              return;
            }
            try {
              const stdout = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(output));
              resolvePromise(parseCliReply(route, stdout));
            } catch (error) {
              rejectPromise(error instanceof CliFailure ? error : new CliFailure('bad-output', route));
            }
          });
        }
        if (terminating) removeOnce();
      });

      if (child.stdout === null || child.stdin === null) {
        settle(() => rejectPromise(new CliFailure('spawn-failed', route)));
        return;
      }
      const stdin = child.stdin;
      stdin.on('error', () => undefined);
      const sendPrompt = () => {
        if (settled || exited) return;
        try {
          stdin.write(cliStdin(route, prompt));
          stdin.end();
        } catch {
          settle(() => rejectPromise(new CliFailure('failed', route)));
        }
      };
      const unreadable = () => settle(() => rejectPromise(new CliFailure('bad-output', route)));
      const timeout = () => settle(() => rejectPromise(new CliFailure('timeout', route)));
      if (route === 'antigravity') {
        startupTimer = setTimeout(timeout, CLI_LAUNCHER_LIMITS.startupTimeoutMs);
      }
      child.stdout.on('error', unreadable);
      child.stdout.on('data', (chunk: Buffer) => {
        if (settled) return;
        size += chunk.length;
        if (size > CLI_LAUNCHER_LIMITS.maxStdoutBytes) {
          settle(() => rejectPromise(new CliFailure('too-large', route)));
          return;
        }
        chunks.push(chunk);
        if (startupTimer !== undefined) {
          const newline = chunk.indexOf(10);
          const end = newline < 0 ? size : size - chunk.length + newline;
          if (end > CLI_LAUNCHER_LIMITS.maxStartupBytes) return unreadable();
          if (newline < 0) return;
          try {
            const line = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, end));
            const status = antigravityStartup(line);
            if (status !== 'ready') return settle(() => rejectPromise(new CliFailure(status, route)));
          } catch {
            return unreadable();
          }
          clearTimeout(startupTimer);
          startupTimer = undefined;
          idleTimer = setTimeout(timeout, AGENT_PROXY_LIMITS.idleTimeoutMs);
          sendPrompt();
        } else idleTimer?.refresh();
      });
      if (route !== 'antigravity') sendPrompt();
    });
  }

  return {
    finishPendingStops() {
      for (const forceStop of pendingStops) forceStop();
    },

    async cliAvailable(route) {
      if (!isCliRoute(route)) return false;
      return (await resolve(route)) !== null;
    },

    async runCli(route, prompt, signal) {
      if (!isCliRoute(route)) throw new TypeError('unknown CLI route');
      if (signal.aborted) throw new CliFailure('aborted', route);
      if (typeof prompt !== 'string' || prompt.trim() === '') throw new CliFailure('bad-input', route);
      if (Buffer.byteLength(prompt, 'utf8') > CLI_LAUNCHER_LIMITS.maxPromptBytes) throw new CliFailure('too-large', route);
      const executable = await resolve(route);
      if (executable === null) throw new CliFailure('not-found', route);
      if (signal.aborted) throw new CliFailure('aborted', route);
      let dir: CliRunDir;
      try {
        dir = await deps.makeRunDir(route);
      } catch {
        throw new CliFailure('spawn-failed', route);
      }
      if (signal.aborted) {
        removeQuietly(dir.root);
        throw new CliFailure('aborted', route);
      }
      return run(route, executable, dir, prompt, signal);
    },
  };
}
