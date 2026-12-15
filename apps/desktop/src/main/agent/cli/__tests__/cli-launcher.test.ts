// Spec: specs/agent-tools.spec.ts (CLI_ROUTES, CLI_EXECUTABLES)
// Acceptance: specs/agent-cli-launcher.feature.md (all sections; fake processes only)
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_PROXY_LIMITS } from '@app/specs/agent-proxy.spec';
import { CLI_ARGS } from '../commands';
import { CLI_LAUNCHER_LIMITS, CliFailure } from '../failure';
import { createCliLauncher, type CliChild, type CliLauncherDeps, type CliSpawnOptions } from '../launcher';

/** A child process whose stdout the test writes and whose stdin it reads. */
function fakeChild(pid = 4242) {
  const events = new EventEmitter();
  const stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  const stdinEvents = new EventEmitter();
  const written: string[] = [];
  const signals: string[] = [];
  let ended = false;
  const child: CliChild = {
    pid,
    stdin: {
      write: (chunk: string) => {
        written.push(chunk);
        return true;
      },
      end: () => {
        ended = true;
      },
      on: (event: string, listener: (error: unknown) => void) => stdinEvents.on(event, listener),
    },
    stdout,
    on: ((event: string, listener: Parameters<EventEmitter['on']>[1]) => events.on(event, listener)) as CliChild['on'],
    kill: (signal?: NodeJS.Signals) => {
      signals.push(`child:${signal ?? 'SIGTERM'}`);
      return true;
    },
  };
  return {
    child,
    stdout,
    written,
    signals,
    stdinEnded: () => ended,
    stdinError: (error: unknown) => stdinEvents.emit('error', error),
    stdoutError: (error: unknown) => stdout.emit('error', error),
    out: (text: string | Buffer) => stdout.emit('data', typeof text === 'string' ? Buffer.from(text) : text),
    finish: (code: number | null, signal: string | null = null) => {
      events.emit('exit', code, signal);
      events.emit('close', code, signal);
    },
    exit: (code: number | null) => events.emit('exit', code, null),
    close: (code: number | null) => events.emit('close', code, null),
    error: (error: NodeJS.ErrnoException) => events.emit('error', error),
  };
}

type Fake = ReturnType<typeof fakeChild>;

function setup(overrides: Partial<CliLauncherDeps> = {}, platform: NodeJS.Platform = 'linux') {
  const fakes: Fake[] = [];
  const spawned: { command: string; args: readonly string[]; options: CliSpawnOptions }[] = [];
  const groupSignals: string[] = [];
  const trees: number[] = [];
  const removed: string[] = [];
  const made: string[] = [];
  const executables = new Set(['/usr/bin/claude', '/usr/bin/agy', '/usr/bin/pi', 'C:\\Tools\\claude.exe']);
  let groupAlive = true;
  const deps: CliLauncherDeps = {
    spawn: (command, args, options) => {
      spawned.push({ command, args, options });
      const fake = fakeChild(4242 + fakes.length);
      fakes.push(fake);
      return fake.child;
    },
    isExecutable: async (file) => executables.has(file),
    pathEnv: platform === 'win32' ? 'C:\\Tools' : '/usr/bin',
    env: { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-secret', LANG: 'C.UTF-8' },
    home: platform === 'win32' ? 'C:\\Users\\u' : '/home/u',
    platform,
    makeRunDir: async () => {
      const root = `/tmp/frost-cli-${made.length + 1}`;
      made.push(root);
      return { root, cwd: `${root}/work`, tmp: `${root}/tmp` };
    },
    removeDir: async (dir) => {
      removed.push(dir);
    },
    killGroup: (pid, signal) => {
      groupSignals.push(`${pid}:${signal}`);
      if (!groupAlive) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
    },
    killTree: (pid) => {
      trees.push(pid);
    },
    ...overrides,
  };
  const launcher = createCliLauncher(deps);
  return {
    launcher,
    fakes,
    spawned,
    groupSignals,
    trees,
    removed,
    made,
    executables,
    killGroupGone: () => {
      groupAlive = false;
    },
  };
}

const flush = async () => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

/** Waits until the launcher has spawned (resolution and the run folder are async). */
async function spawnedChild(t: ReturnType<typeof setup>, index = 0): Promise<Fake> {
  for (let attempt = 0; attempt < 50 && t.fakes.length <= index; attempt += 1) await flush();
  const fake = t.fakes[index];
  if (fake === undefined) throw new Error('nothing spawned');
  return fake;
}

const claudeReply = (text: string) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text });

async function failureOf(promise: Promise<unknown>): Promise<CliFailure> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CliFailure) return error;
    throw error;
  }
  throw new Error('expected a CliFailure');
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('cli-available-never-launches', () => {
  test('answers from the file system only', async () => {
    const t = setup();
    await expect(t.launcher.cliAvailable('claude-code')).resolves.toBe(true);
    t.executables.delete('/usr/bin/agy');
    await expect(t.launcher.cliAvailable('antigravity')).resolves.toBe(false);
    expect(t.spawned).toEqual([]);
    expect(t.made).toEqual([]);
  });

  test('an unknown route is never available', async () => {
    const t = setup();
    await expect(t.launcher.cliAvailable('claude' as never)).resolves.toBe(false);
  });
});

describe('cli-run-not-found', () => {
  test('a missing executable rejects not-found and starts nothing', async () => {
    const t = setup();
    t.executables.clear();
    const failure = await failureOf(t.launcher.runCli('pi', 'hi', new AbortController().signal));
    expect(failure.code).toBe('not-found');
    expect(t.spawned).toEqual([]);
    expect(t.made).toEqual([]);
  });
});

describe('cli-prompt-bounds', () => {
  test('an empty or oversized prompt is refused before anything starts', async () => {
    const t = setup();
    expect((await failureOf(t.launcher.runCli('pi', '', new AbortController().signal))).code).toBe('bad-input');
    expect((await failureOf(t.launcher.runCli('pi', 42 as never, new AbortController().signal))).code).toBe('bad-input');
    const big = 'x'.repeat(CLI_LAUNCHER_LIMITS.maxPromptBytes + 1);
    expect((await failureOf(t.launcher.runCli('pi', big, new AbortController().signal))).code).toBe('too-large');
    // Multi-byte characters count in UTF-8 bytes.
    const wide = 'é'.repeat(Math.floor(CLI_LAUNCHER_LIMITS.maxPromptBytes / 2) + 1);
    expect((await failureOf(t.launcher.runCli('pi', wide, new AbortController().signal))).code).toBe('too-large');
    expect(t.spawned).toEqual([]);
  });
});

test('cli-child-path: a Finder launch can find the interpreter for an installed script', async () => {
  const t = setup({ pathEnv: '/usr/bin::./bin:/bin', home: '/Users/u' }, 'darwin');
  t.executables.clear();
  t.executables.add('/opt/homebrew/bin/pi');
  const run = t.launcher.runCli('pi', 'hello', new AbortController().signal);
  const fake = await spawnedChild(t);
  fake.out('answer');
  fake.finish(0);
  await expect(run).resolves.toBe('answer');
  expect(t.spawned[0]?.options.env['PATH']).toBe('/usr/bin:/bin:/Users/u/.local/bin:/opt/homebrew/bin:/usr/local/bin');
});

describe('cli-spawn-options and cli-prompt-on-stdin', () => {
  test('fixed command and argv, private cwd, minimal env, no shell, own group, stderr ignored', async () => {
    const t = setup();
    const run = t.launcher.runCli('claude-code', 'secret prompt text', new AbortController().signal);
    const fake = await spawnedChild(t);
    const [call] = t.spawned;
    expect(call?.command).toBe('/usr/bin/claude');
    expect(call?.args).toEqual(CLI_ARGS['claude-code']);
    expect(call?.args.join(' ')).not.toContain('secret prompt text');
    expect(call?.options).toEqual({
      cwd: '/tmp/frost-cli-1/work',
      env: expect.any(Object),
      stdio: ['pipe', 'pipe', 'ignore'],
      shell: false,
      windowsHide: true,
      detached: true,
    });
    expect(call?.options.env['ANTHROPIC_API_KEY']).toBeUndefined();
    expect(call?.options.env['HOME']).toBe('/home/u');
    expect(call?.options.env['TMPDIR']).toBe('/tmp/frost-cli-1/tmp');
    expect(fake.written.join('')).toBe('secret prompt text');
    expect(fake.stdinEnded()).toBe(true);
    fake.out(claudeReply('done'));
    fake.finish(0);
    await expect(run).resolves.toBe('done');
  });

  test('cli-antigravity-startup: wait for the requested agent before sending the stream-json line', async () => {
    const t = setup();
    const run = t.launcher.runCli('antigravity', 'hello', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out('{"event":"init","init":');
    expect(fake.written).toEqual([]);
    fake.out('{"agent":"frost-chat","permission_mode":"request-review","tools":["search_web"]}}\n');
    expect(JSON.parse(fake.written.join(''))).toEqual({ event: 'user', message: { content: 'hello' } });
    fake.out(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'hi back\n' } })}\n`);
    fake.finish(0);
    await expect(run).resolves.toBe('hi back');
  });

  test('cli-antigravity-startup-error: a failed sign-in before init withholds the prompt and gives sign-in guidance', async () => {
    const t = setup();
    const run = t.launcher.runCli('antigravity', 'secret', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out('{"event":"result","result":{"status":"ERROR","error":"private account detail"}}\n');
    fake.finish(1);
    const failure = await failureOf(run);
    expect(fake.written).toEqual([]);
    expect(failure.code).toBe('failed');
    expect(failure.message).not.toContain('private account detail');
  });

  test('cli-antigravity-idle: progress resets the timer and a stalled stream stops', async () => {
    const t = setup();
    const run = t.launcher.runCli('antigravity', 'hello', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out('{"event":"init","init":{"agent":"frost-chat","permission_mode":"request-review","tools":[]}}\n');
    vi.advanceTimersByTime(AGENT_PROXY_LIMITS.idleTimeoutMs - 1);
    fake.out('{"event":"step_update"}\n');
    vi.advanceTimersByTime(AGENT_PROXY_LIMITS.idleTimeoutMs - 1);
    expect(t.groupSignals).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
    expect((await failureOf(run)).code).toBe('timeout');
  });

  test.each(['wrong agent', 'always-proceed', 'timeout', 'abort', 'invalid', 'oversized', 'invalid encoding'])('cli-antigravity-startup: withhold the prompt on %s', async (why) => {
    const t = setup();
    const controller = new AbortController();
    const run = t.launcher.runCli('antigravity', 'secret', controller.signal);
    const fake = await spawnedChild(t);
    expect(fake.written).toEqual([]);
    if (why === 'timeout') vi.advanceTimersByTime(30_000);
    else if (why === 'abort') controller.abort();
    else if (why === 'invalid') fake.out('{"event":"result"}\n');
    else if (why === 'invalid encoding') fake.out(Buffer.concat([Buffer.from('{"x":"'), Buffer.from([255]), Buffer.from('","event":"init","init":{"agent":"frost-chat","permission_mode":"request-review","tools":[]}}\n')]));
    else if (why === 'oversized') fake.out('x'.repeat(70_000));
    else fake.out(JSON.stringify({ event: 'init', init: { agent: why === 'wrong agent' ? 'default' : 'frost-chat', permission_mode: why === 'always-proceed' ? why : 'request-review', tools: [] } }) + '\n');
    fake.out('{"event":"init","init":{"agent":"frost-chat","permission_mode":"request-review","tools":[]}}\n');
    expect(fake.written).toEqual([]);
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
    await expect(run).rejects.toBeInstanceOf(CliFailure);
  });

  test('Windows: not detached, the .exe path', async () => {
    const t = setup({}, 'win32');
    const run = t.launcher.runCli('claude-code', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    expect(t.spawned[0]?.command).toBe('C:\\Tools\\claude.exe');
    expect(t.spawned[0]?.options.detached).toBe(false);
    fake.out(claudeReply('ok'));
    fake.finish(0);
    await expect(run).resolves.toBe('ok');
  });

  test('a stdin error (the CLI closed it) does not throw; the exit decides', async () => {
    const t = setup();
    const run = t.launcher.runCli('pi', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.stdinError(Object.assign(new Error('EPIPE'), { code: 'EPIPE' }));
    fake.finish(1);
    expect((await failureOf(run)).code).toBe('failed');
  });
});

describe('cli-parse-failures (process)', () => {
  test('a nonzero exit rejects failed even with a reply on stdout', async () => {
    const t = setup();
    const run = t.launcher.runCli('claude-code', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out(claudeReply('partial'));
    fake.finish(1);
    expect((await failureOf(run)).code).toBe('failed');
  });

  test('killed by a signal rejects failed', async () => {
    const t = setup();
    const run = t.launcher.runCli('pi', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.finish(null, 'SIGKILL');
    expect((await failureOf(run)).code).toBe('failed');
  });

  test('a spawn error: ENOENT is not-found, anything else spawn-failed', async () => {
    const t = setup();
    const first = t.launcher.runCli('pi', 'x', new AbortController().signal);
    (await spawnedChild(t, 0)).error(Object.assign(new Error('spawn /usr/bin/pi ENOENT'), { code: 'ENOENT' }));
    expect((await failureOf(first)).code).toBe('not-found');
    const second = t.launcher.runCli('pi', 'x', new AbortController().signal);
    (await spawnedChild(t, 1)).error(Object.assign(new Error('EACCES /usr/bin/pi'), { code: 'EACCES' }));
    const failure = await failureOf(second);
    expect(failure.code).toBe('spawn-failed');
    expect(failure.message).not.toContain('/usr/bin');
  });

  test('spawn throwing synchronously rejects spawn-failed and removes the folder', async () => {
    const t = setup({
      spawn: () => {
        throw new Error('bad');
      },
    });
    expect((await failureOf(t.launcher.runCli('pi', 'x', new AbortController().signal))).code).toBe('spawn-failed');
    expect(t.removed).toEqual(['/tmp/frost-cli-1']);
  });

  test('a run folder that cannot be made rejects spawn-failed', async () => {
    const t = setup({
      makeRunDir: async () => {
        throw new Error('ENOSPC');
      },
    });
    expect((await failureOf(t.launcher.runCli('pi', 'x', new AbortController().signal))).code).toBe('spawn-failed');
    expect(t.spawned).toEqual([]);
  });
});

test.each(['pipe', 'encoding'])('cli-unreadable-stdout: %s error discards partial text', async (kind) => {
  const t = setup();
  const run = t.launcher.runCli('pi', 'hi', new AbortController().signal);
  const fake = await spawnedChild(t);
  fake.out('partial');
  if (kind === 'pipe') fake.stdoutError(new Error('private error'));
  else fake.out(Buffer.from([0xff]));
  fake.finish(0);
  const error = await failureOf(run);
  expect(error.code).toBe('bad-output');
  expect(error.message).not.toMatch(/partial|private/);
});

describe('cli-bounded-stdout', () => {
  test('stdout over the cap stops the process and rejects too-large', async () => {
    const t = setup();
    const run = t.launcher.runCli('pi', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    for (let sent = 0; sent <= CLI_LAUNCHER_LIMITS.maxStdoutBytes; sent += chunk.length) fake.out(chunk);
    expect((await failureOf(run)).code).toBe('too-large');
    expect(t.groupSignals).toContain('4242:SIGTERM');
  });
});

test('cli-exit-drain: an inherited stdout handle cannot stall a completed Windows process', async () => {
  const t = setup({}, 'win32');
  const run = t.launcher.runCli('claude-code', 'hi', new AbortController().signal);
  const fake = await spawnedChild(t);
  fake.out(claudeReply('partial'));
  fake.exit(0);
  vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs * 2);
  expect(fake.stdout.destroy).toHaveBeenCalledTimes(1);
  expect((await failureOf(run)).code).toBe('bad-output');
  expect(t.trees).toEqual([]);
});

describe('cli-quit-cleanup', () => {
  test('finish pending process group stops immediately on quit, exactly once', async () => {
    const t = setup();
    const controller = new AbortController();
    const run = t.launcher.runCli('pi', 'x', controller.signal);
    await spawnedChild(t);
    controller.abort();
    await failureOf(run);
    t.launcher.finishPendingStops();
    expect(t.groupSignals).toEqual(['4242:SIGTERM', '4242:SIGKILL']);
    t.launcher.finishPendingStops();
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs);
    expect(t.groupSignals).toHaveLength(2);
  });

  test('a missing group on exit is never signalled again', async () => {
    const t = setup();
    const run = t.launcher.runCli('pi', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    t.killGroupGone();
    fake.out('answer');
    fake.finish(0);
    await run;
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs);
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
  });
});

describe('cli-abort-escalates', () => {
  test('already aborted: rejects aborted, starts nothing', async () => {
    const t = setup();
    const controller = new AbortController();
    controller.abort();
    expect((await failureOf(t.launcher.runCli('pi', 'x', controller.signal))).code).toBe('aborted');
    expect(t.spawned).toEqual([]);
  });

  test('aborted while the run folder is being made: nothing starts, the folder is removed', async () => {
    const controller = new AbortController();
    const t = setup({
      makeRunDir: async () => {
        controller.abort();
        return { root: '/tmp/frost-cli-9', cwd: '/tmp/frost-cli-9/work', tmp: '/tmp/frost-cli-9/tmp' };
      },
    });
    expect((await failureOf(t.launcher.runCli('pi', 'x', controller.signal))).code).toBe('aborted');
    expect(t.spawned).toEqual([]);
    expect(t.removed).toEqual(['/tmp/frost-cli-9']);
  });

  test('POSIX: SIGTERM to the group at once, SIGKILL after the grace period, folder removed after close', async () => {
    const t = setup();
    const controller = new AbortController();
    const run = t.launcher.runCli('claude-code', 'x', controller.signal);
    const fake = await spawnedChild(t);
    controller.abort();
    expect((await failureOf(run)).code).toBe('aborted');
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs - 1);
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
    vi.advanceTimersByTime(1);
    expect(t.groupSignals).toEqual(['4242:SIGTERM', '4242:SIGKILL']);
    expect(t.removed).toEqual([]);
    fake.finish(null, 'SIGKILL');
    await flush();
    expect(t.removed).toEqual(['/tmp/frost-cli-1']);
  });

  test('POSIX: a group already gone falls back to the child while it runs', async () => {
    const t = setup();
    t.killGroupGone();
    const controller = new AbortController();
    const run = t.launcher.runCli('pi', 'x', controller.signal);
    const fake = await spawnedChild(t);
    controller.abort();
    await failureOf(run);
    expect(fake.signals).toEqual(['child:SIGTERM']);
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs);
    expect(fake.signals).toEqual(['child:SIGTERM', 'child:SIGKILL']);
  });

  test('Windows: the process tree is force-ended while it runs', async () => {
    const t = setup({}, 'win32');
    const controller = new AbortController();
    const run = t.launcher.runCli('claude-code', 'x', controller.signal);
    const fake = await spawnedChild(t);
    controller.abort();
    await failureOf(run);
    expect(t.trees).toEqual([4242]);
    expect(t.groupSignals).toEqual([]);
    expect(fake.signals).toEqual(['child:SIGKILL']);
  });

  test('Windows: an exited process is never signalled (its pid may be reused)', async () => {
    const t = setup({}, 'win32');
    const run = t.launcher.runCli('claude-code', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out(claudeReply('ok'));
    fake.finish(0);
    await run;
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs * 3);
    expect(t.trees).toEqual([]);
    expect(fake.signals).toEqual([]);
  });

  test('the folder is removed even when the process never closes', async () => {
    const t = setup();
    const controller = new AbortController();
    const run = t.launcher.runCli('pi', 'x', controller.signal);
    await spawnedChild(t);
    controller.abort();
    await failureOf(run);
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs * 2);
    await flush();
    expect(t.removed).toEqual(['/tmp/frost-cli-1']);
  });
});

describe('cli-private-cwd and cli-settles-once', () => {
  test('success: the group is signalled (leftovers), the folder removed once', async () => {
    const t = setup();
    const run = t.launcher.runCli('pi', 'x', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out('answer\n');
    fake.exit(0);
    // The exit signals what the CLI left behind so stdout can close.
    expect(t.groupSignals).toEqual(['4242:SIGTERM']);
    fake.close(0);
    await expect(run).resolves.toBe('answer');
    await flush();
    expect(t.removed).toEqual(['/tmp/frost-cli-1']);
    vi.advanceTimersByTime(CLI_LAUNCHER_LIMITS.stopGraceMs * 3);
    await flush();
    expect(t.removed).toEqual(['/tmp/frost-cli-1']);
  });

  test('each run gets its own folder', async () => {
    const t = setup();
    const first = t.launcher.runCli('pi', 'a', new AbortController().signal);
    const second = t.launcher.runCli('pi', 'b', new AbortController().signal);
    const one = await spawnedChild(t, 0);
    const two = await spawnedChild(t, 1);
    expect(t.spawned.map((call) => call.options.cwd)).toEqual(['/tmp/frost-cli-1/work', '/tmp/frost-cli-2/work']);
    one.out('1');
    one.finish(0);
    two.out('2');
    two.finish(0);
    await expect(first).resolves.toBe('1');
    await expect(second).resolves.toBe('2');
  });

  test('output after an abort is ignored and the abort listener is removed', async () => {
    const t = setup();
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const run = t.launcher.runCli('pi', 'x', controller.signal);
    const fake = await spawnedChild(t);
    controller.abort();
    expect((await failureOf(run)).code).toBe('aborted');
    fake.out('late');
    fake.finish(0);
    await flush();
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  test('a finished run detaches from the signal', async () => {
    const t = setup();
    const controller = new AbortController();
    const run = t.launcher.runCli('pi', 'x', controller.signal);
    const fake = await spawnedChild(t);
    fake.out('ok');
    fake.finish(0);
    await expect(run).resolves.toBe('ok');
    const before = t.groupSignals.length;
    controller.abort();
    expect(t.groupSignals.length).toBe(before);
  });
});

describe('cli-fixed-errors (process)', () => {
  test('nothing from stdout, the path or the prompt reaches a rejection', async () => {
    const t = setup();
    const run = t.launcher.runCli('claude-code', 'PROMPT-MARKER', new AbortController().signal);
    const fake = await spawnedChild(t);
    fake.out(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'STDOUT-MARKER' }));
    fake.finish(0);
    const failure = await failureOf(run);
    expect(failure.code).toBe('failed');
    expect(`${failure.message} ${String(failure.stack)}`).not.toMatch(/PROMPT-MARKER|STDOUT-MARKER|\/usr\/bin/);
  });
});
