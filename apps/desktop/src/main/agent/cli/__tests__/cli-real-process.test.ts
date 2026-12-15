// Spec: specs/agent-tools.spec.ts (CLI_EXECUTABLES)
// Acceptance: specs/agent-cli-launcher.feature.md (cli-real-process). Fake CLI scripts only: no
// installed CLI and no provider is ever started.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { CLI_ARGS } from '../commands';
import { CliFailure } from '../failure';
import { createCliLauncher } from '../launcher';
import { nodeCliDeps } from '../node';

const posix = process.platform !== 'win32';

let scratch = '';
let bin = '';

/** Writes an executable fake CLI that runs `body` with this test's Node. */
function fakeCli(name: string, body: string) {
  const file = path.join(bin, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(check: () => boolean, ms = 5_000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'frost-cli-test-'));
  bin = path.join(scratch, 'bin');
  fs.mkdirSync(bin);
});
afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

describe.skipIf(!posix)('cli-real-process', () => {
  test('cli-child-path: an env node shebang works from a per-user install outside PATH', async () => {
    const local = path.join(scratch, '.local/bin');
    fs.mkdirSync(local, { recursive: true });
    fs.symlinkSync(process.execPath, path.join(local, 'node'));
    fs.writeFileSync(path.join(local, 'pi'), '#!/usr/bin/env node\nprocess.stdin.resume(); console.log("ok");\n', { mode: 0o700 });
    const launcher = createCliLauncher({ ...nodeCliDeps(), home: scratch, pathEnv: bin, env: { PATH: bin } });
    await expect(launcher.runCli('pi', 'hello', new AbortController().signal)).resolves.toBe('ok');
  });

  test('a fake claude answers from stdin, in an empty private folder, with the minimal env', async () => {
    fakeCli(
      'claude',
      `
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  const fs = require('node:fs');
  // Like process.cwd(), resolve links (macOS /tmp) while the run's directories still exist.
  const tmp = fs.realpathSync(process.env.TMPDIR);
  const report = { input, argv: process.argv.slice(2), cwd: process.cwd(), entries: fs.readdirSync('.'), env: Object.keys(process.env).sort(), tmp };
  process.stderr.write('diagnostic that must not leak');
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(report) }) + '\\n');
});`,
    );
    const launcher = createCliLauncher({ ...nodeCliDeps(), home: scratch, pathEnv: bin, env: { PATH: bin, ANTHROPIC_API_KEY: 'sk-secret', NODE_OPTIONS: '--inspect' } });
    await expect(launcher.cliAvailable('claude-code')).resolves.toBe(true);
    await expect(launcher.cliAvailable('antigravity')).resolves.toBe(false);
    const reply = await launcher.runCli('claude-code', 'hello from frost', new AbortController().signal);
    const report = JSON.parse(reply) as { input: string; argv: string[]; cwd: string; entries: string[]; env: string[]; tmp: string };
    expect(report.input).toBe('hello from frost');
    expect(report.argv).toEqual([...CLI_ARGS['claude-code']]);
    expect(report.entries).toEqual([]);
    expect(path.basename(report.cwd)).toBe('work');
    expect(path.basename(report.tmp)).toBe('tmp');
    expect(path.dirname(report.tmp)).toBe(path.dirname(report.cwd));
    expect(report.env).not.toContain('ANTHROPIC_API_KEY');
    expect(report.env).not.toContain('NODE_OPTIONS');
    // The run's folder is gone once the call has finished.
    await until(() => !fs.existsSync(path.dirname(report.cwd)));
  });

  test('cli-antigravity-startup: a fake agy reads the private agent definition and answers over stream-json', async () => {
    fakeCli(
      'agy',
      `
const agent = require('node:fs').readFileSync('.agents/agents/frost-chat.md', 'utf8');
if (!['name: frost-chat', 'excludeDefaultComponents: true', 'tools: []', 'commandExecutionPolicy: off'].every(field => agent.includes(field))) process.exit(1);
process.stdout.write(JSON.stringify({ event: 'init', init: { agent: 'frost-chat', permission_mode: 'request-review', tools: [] } }) + '\\n');
let input = '';
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  const message = JSON.parse(input.trim());
  process.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'got: ' + message.message.content + '\\n' } }) + '\\n');
});`,
    );
    const launcher = createCliLauncher({ ...nodeCliDeps(), home: scratch, pathEnv: bin, env: { PATH: bin } });
    await expect(launcher.runCli('antigravity', 'ping', new AbortController().signal)).resolves.toBe('got: ping');
  });

  test('an abort kills a hanging CLI that ignores SIGTERM, and the child it started', async () => {
    const pids = path.join(scratch, 'pids');
    fakeCli(
      'pi',
      `
process.on('SIGTERM', () => {});
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: 'ignore' });
require('node:fs').writeFileSync(${JSON.stringify(pids)}, JSON.stringify([process.pid, child.pid]));
setInterval(() => {}, 1000);`,
    );
    const launcher = createCliLauncher({ ...nodeCliDeps(), home: scratch, pathEnv: bin, env: { PATH: bin }, stopGraceMs: 200 });
    const controller = new AbortController();
    const run = launcher.runCli('pi', 'hang', controller.signal);
    await until(() => fs.existsSync(pids) && fs.readFileSync(pids, 'utf8').length > 0);
    const [leader, grandchild] = JSON.parse(fs.readFileSync(pids, 'utf8')) as [number, number];
    expect(alive(leader)).toBe(true);
    expect(alive(grandchild)).toBe(true);
    controller.abort();
    await expect(run).rejects.toBeInstanceOf(CliFailure);
    await until(() => !alive(leader) && !alive(grandchild));
  });

  test('a nonzero exit with stderr text rejects with the fixed message only', async () => {
    fakeCli('pi', `process.stderr.write('Error: STDERR-MARKER'); process.stdout.write('STDOUT-MARKER'); process.exit(3);`);
    const launcher = createCliLauncher({ ...nodeCliDeps(), home: scratch, pathEnv: bin, env: { PATH: bin } });
    const failure = await launcher.runCli('pi', 'x', new AbortController().signal).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(CliFailure);
    expect((failure as CliFailure).code).toBe('failed');
    expect((failure as CliFailure).message).not.toMatch(/MARKER|3/);
  });
});
