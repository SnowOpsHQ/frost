import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliRoute } from '@app/specs/agent-tools.spec';
import { ANTIGRAVITY_AGENT, ANTIGRAVITY_AGENT_NAME } from './commands';
import type { CliLauncherDeps, CliSpawn } from './launcher';

// The launcher's operating-system pieces (main only; tests pass fakes, or these with a fake CLI on
// a test `PATH`). `spawn` never uses a shell whatever the caller passes.

/** `spawn`, never through a shell. */
export const nodeCliSpawn: CliSpawn = (command, args, options) => spawn(command, [...args], { ...options, stdio: [...options.stdio], shell: false });

/** A regular file this account may execute (Windows: a regular file). */
export async function isExecutableFile(file: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(file);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') await fs.promises.access(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** A private workspace. Only Antigravity needs a fixed agent definition. */
export async function makeCliRunDir(route: CliRoute): Promise<{ root: string; cwd: string; tmp: string }> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'frost-cli-'));
  const cwd = path.join(root, 'work');
  const tmp = path.join(root, 'tmp');
  try {
    await fs.promises.mkdir(cwd, { mode: 0o700 });
    await fs.promises.mkdir(tmp, { mode: 0o700 });
    if (route === 'antigravity') {
      const agents = path.join(cwd, '.agents', 'agents');
      await fs.promises.mkdir(agents, { recursive: true, mode: 0o700 });
      await fs.promises.writeFile(path.join(agents, ANTIGRAVITY_AGENT_NAME + '.md'), ANTIGRAVITY_AGENT, { mode: 0o600, flag: 'wx' });
    }
  } catch (error) {
    await removeCliRunDir(root);
    throw error;
  }
  return { root, cwd, tmp };
}

/** Removes a run's folder; retried briefly (on Windows a working directory is busy until its process exits). */
export const removeCliRunDir = (dir: string): Promise<void> => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

/** `taskkill.exe` by absolute path under the system folder, never looked up on `PATH`. */
function windowsTaskkill(): string {
  const root = process.env['SystemRoot'] ?? process.env['SYSTEMROOT'] ?? 'C:\\Windows';
  return path.win32.isAbsolute(root) ? path.win32.join(root, 'System32', 'taskkill.exe') : 'C:\\Windows\\System32\\taskkill.exe';
}

export function nodeCliDeps(): CliLauncherDeps {
  return {
    spawn: nodeCliSpawn,
    isExecutable: isExecutableFile,
    pathEnv: process.env['PATH'] ?? '',
    env: process.env,
    home: os.homedir(),
    platform: process.platform,
    makeRunDir: makeCliRunDir,
    removeDir: removeCliRunDir,
    killGroup: (pid, signal) => process.kill(-pid, signal),
    killTree: (pid) => {
      execFile(windowsTaskkill(), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, shell: false, timeout: 10_000 }, () => undefined);
    },
  };
}
