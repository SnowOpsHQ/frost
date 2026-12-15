// Spec: specs/agent-tools.spec.ts (CLI_ROUTES, CLI_EXECUTABLES)
// Acceptance: specs/agent-cli-launcher.feature.md (Finding the program, Environment and working directory)
import { describe, expect, test } from 'vitest';
import { CLI_ROUTES } from '@app/specs/agent-tools.spec';
import { cliEnv } from '../env';
import { cliSearchFolders, resolveCliExecutable } from '../resolve';

describe('cli-resolve-absolute-executable', () => {
  test('POSIX: absolute PATH folders first, then the fixed per-user folders; relative and empty skipped', () => {
    expect(cliSearchFolders({ pathEnv: '/usr/bin::bin:./x:/opt/tools/bin:/usr/bin', platform: 'linux', home: '/home/u' })).toEqual([
      '/usr/bin',
      '/opt/tools/bin',
      '/home/u/.local/bin',
    ]);
    expect(cliSearchFolders({ pathEnv: '/usr/bin:/bin', platform: 'darwin', home: '/Users/u' })).toEqual([
      '/usr/bin',
      '/bin',
      '/Users/u/.local/bin',
      '/opt/homebrew/bin',
      '/usr/local/bin',
    ]);
  });

  test('a relative home adds no per-user folder', () => {
    expect(cliSearchFolders({ pathEnv: '/usr/bin', platform: 'linux', home: 'relative' })).toEqual(['/usr/bin']);
  });

  test('Windows: semicolon PATH, absolute folders only, the per-user folder', () => {
    expect(cliSearchFolders({ pathEnv: 'C:\\Windows\\System32;;.\\bin;D:\\Tools', platform: 'win32', home: 'C:\\Users\\u' })).toEqual([
      'C:\\Windows\\System32',
      'D:\\Tools',
      'C:\\Users\\u\\.local\\bin',
    ]);
  });

  test('the first executable match wins; non-executables are skipped', async () => {
    const executables = new Set(['/opt/tools/bin/claude']);
    const asked: string[] = [];
    const isExecutable = async (file: string) => {
      asked.push(file);
      return executables.has(file);
    };
    await expect(resolveCliExecutable('claude', ['/usr/bin', '/opt/tools/bin'], 'linux', isExecutable)).resolves.toBe('/opt/tools/bin/claude');
    expect(asked).toEqual(['/usr/bin/claude', '/opt/tools/bin/claude']);
    await expect(resolveCliExecutable('agy', ['/usr/bin'], 'linux', isExecutable)).resolves.toBeNull();
  });

  test('Windows: only .exe counts (.cmd and .bat need a shell)', async () => {
    const asked: string[] = [];
    const found = await resolveCliExecutable('pi', ['C:\\Tools'], 'win32', async (file) => {
      asked.push(file);
      return true;
    });
    expect(found).toBe('C:\\Tools\\pi.exe');
    expect(asked).toEqual(['C:\\Tools\\pi.exe']);
  });

  test('a name with a separator or a relative folder is never looked up', async () => {
    const isExecutable = async () => true;
    await expect(resolveCliExecutable('../claude', ['/usr/bin'], 'linux', isExecutable)).resolves.toBeNull();
    await expect(resolveCliExecutable('claude', ['bin'], 'linux', isExecutable)).resolves.toBeNull();
  });

  test('an isExecutable that throws counts as not found', async () => {
    await expect(
      resolveCliExecutable('claude', ['/usr/bin'], 'linux', async () => {
        throw new Error('EACCES');
      }),
    ).resolves.toBeNull();
  });
});

const INHERITED: Record<string, string> = {
  PATH: '/usr/bin:/bin',
  HOME: '/somewhere/else',
  USER: 'u',
  LOGNAME: 'u',
  LANG: 'en_US.UTF-8',
  LC_ALL: 'C.UTF-8',
  TZ: 'UTC',
  XDG_CONFIG_HOME: '/home/u/.config',
  XDG_RUNTIME_DIR: '/run/user/1000',
  DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
  HTTPS_PROXY: 'http://proxy:3128',
  no_proxy: 'localhost',
  NODE_EXTRA_CA_CERTS: '/etc/ca.pem',
  CLAUDE_CONFIG_DIR: '/home/u/.claude-work',
  PI_CODING_AGENT_DIR: '/home/u/.pi-alt',
  // Never passed:
  ANTHROPIC_API_KEY: 'sk-ant-secret',
  ANTHROPIC_AUTH_TOKEN: 'secret',
  CLAUDE_CODE_OAUTH_TOKEN: 'secret',
  OPENAI_API_KEY: 'secret',
  GEMINI_API_KEY: 'secret',
  GOOGLE_API_KEY: 'secret',
  GOOGLE_APPLICATION_CREDENTIALS: '/secret.json',
  AWS_SECRET_ACCESS_KEY: 'secret',
  GITHUB_TOKEN: 'secret',
  ELECTRON_RUN_AS_NODE: '1',
  NODE_OPTIONS: '--require /tmp/evil.js',
  LD_PRELOAD: '/tmp/evil.so',
  DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
  SSH_AUTH_SOCK: '/tmp/agent.sock',
  DISPLAY: ':0',
  FROST_SOMETHING: 'x',
  TMPDIR: '/tmp',
};

describe('cli-minimal-env', () => {
  test('POSIX: an allowlist, home from main, private TMPDIR, quiet flags', () => {
    for (const route of CLI_ROUTES) {
      const env = cliEnv({ route, source: INHERITED, platform: 'linux', home: '/home/u', tempDir: '/tmp/frost-cli-1/tmp' });
      expect(env['PATH']).toBeUndefined(); // Only the launcher supplies the filtered search folders.
      expect(env['HOME']).toBe('/home/u');
      expect(env['USER']).toBe('u');
      expect(env['LANG']).toBe('en_US.UTF-8');
      expect(env['XDG_CONFIG_HOME']).toBe('/home/u/.config');
      expect(env['DBUS_SESSION_BUS_ADDRESS']).toBe('unix:path=/run/user/1000/bus');
      expect(env['HTTPS_PROXY']).toBe('http://proxy:3128');
      expect(env['no_proxy']).toBe('localhost');
      expect(env['NODE_EXTRA_CA_CERTS']).toBe('/etc/ca.pem');
      expect(env['TMPDIR']).toBe('/tmp/frost-cli-1/tmp');
      expect(env['NO_COLOR']).toBe('1');
      expect(env['TERM']).toBe('dumb');
      for (const name of Object.keys(env)) {
        expect(name).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ELECTRON_|^NODE_OPTIONS$|^LD_|^DYLD_|SSH_AUTH|^DISPLAY$|^FROST_/i);
      }
      for (const value of Object.values(env)) expect(value).not.toContain('secret');
    }
  });

  test('each route gets its own config folder variable and quiet settings only', () => {
    const claude = cliEnv({ route: 'claude-code', source: INHERITED, platform: 'linux', home: '/home/u', tempDir: '/t' });
    expect(claude['CLAUDE_CONFIG_DIR']).toBe('/home/u/.claude-work');
    expect(claude['DISABLE_AUTOUPDATER']).toBe('1');
    expect(claude['PI_CODING_AGENT_DIR']).toBeUndefined();
    const pi = cliEnv({ route: 'pi', source: INHERITED, platform: 'linux', home: '/home/u', tempDir: '/t' });
    expect(pi['PI_CODING_AGENT_DIR']).toBe('/home/u/.pi-alt');
    expect(pi['PI_OFFLINE']).toBe('1');
    expect(pi['PI_SKIP_VERSION_CHECK']).toBe('1');
    expect(pi['CLAUDE_CONFIG_DIR']).toBeUndefined();
    const agy = cliEnv({ route: 'antigravity', source: INHERITED, platform: 'linux', home: '/home/u', tempDir: '/t' });
    expect(agy['CLAUDE_CONFIG_DIR']).toBeUndefined();
    expect(agy['PI_CODING_AGENT_DIR']).toBeUndefined();
  });

  test('empty and multi-line values are dropped', () => {
    const env = cliEnv({ route: 'pi', source: { PATH: '/usr/bin', LANG: '', TZ: 'a\nb' }, platform: 'linux', home: '/home/u', tempDir: '/t' });
    expect(env['LANG']).toBeUndefined();
    expect(env['TZ']).toBeUndefined();
  });

  test('Windows: system folders kept (any case), TEMP and TMP private, home as USERPROFILE', () => {
    const env = cliEnv({
      route: 'claude-code',
      source: { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', APPDATA: 'C:\\Users\\u\\AppData\\Roaming', LOCALAPPDATA: 'C:\\L', PATHEXT: '.EXE', ANTHROPIC_API_KEY: 'secret', TEMP: 'C:\\T' },
      platform: 'win32',
      home: 'C:\\Users\\u',
      tempDir: 'C:\\T\\frost-cli-1\\tmp',
    });
    expect(env['PATH']).toBeUndefined();
    expect(env['SystemRoot']).toBe('C:\\Windows');
    expect(env['APPDATA']).toBe('C:\\Users\\u\\AppData\\Roaming');
    expect(env['USERPROFILE']).toBe('C:\\Users\\u');
    expect(env['TEMP']).toBe('C:\\T\\frost-cli-1\\tmp');
    expect(env['TMP']).toBe('C:\\T\\frost-cli-1\\tmp');
    expect(env['ANTHROPIC_API_KEY']).toBeUndefined();
  });
});
