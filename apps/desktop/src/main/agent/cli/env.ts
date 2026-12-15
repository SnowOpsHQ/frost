import type { CliRoute } from '@app/specs/agent-tools.spec';

// A CLI's environment (acceptance `specs/agent-cli-launcher.feature.md`, Environment and working
// directory). An allowlist: what the program needs to find its own login and reach the network
// the way the user's terminal would, and nothing else. No API key or token of any provider, no
// `NODE_OPTIONS`, `ELECTRON_RUN_AS_NODE`, loader variable, display or agent socket passes, so the
// CLI uses the account it was signed in with, never a key frost or the shell happens to hold.

/** Kept on every platform when set (exact names; proxies in both cases). */
const COMMON = [
  'PATH',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TZ',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
] as const;

/**
 * POSIX: the account names, the XDG folders (where a CLI may keep its login) and the session bus
 * with its runtime folder (the keyring a CLI may store its login in).
 */
const POSIX = ['USER', 'LOGNAME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS'] as const;

/** Windows: the system and profile folders programs expect. */
const WINDOWS = [
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'PATHEXT',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'CommonProgramFiles',
  'USERNAME',
  'USERDOMAIN',
  'COMPUTERNAME',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
] as const;

/** The route's own config folder variable, when the user moved it. */
const ROUTE_KEEP: Record<CliRoute, readonly string[]> = {
  'claude-code': ['CLAUDE_CONFIG_DIR'],
  antigravity: [],
  pi: ['PI_CODING_AGENT_DIR'],
};

/** Set for the route: no self-update or version check during a turn. */
const ROUTE_SET: Record<CliRoute, Readonly<Record<string, string>>> = {
  'claude-code': { DISABLE_AUTOUPDATER: '1' },
  antigravity: {},
  pi: { PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1' },
};

export interface CliEnvInput {
  readonly route: CliRoute;
  /** main's environment (read only for the allowlisted names). */
  readonly source: Readonly<Record<string, string | undefined>>;
  readonly platform: NodeJS.Platform;
  /** The user's home folder: the CLI finds its own login under it. */
  readonly home: string;
  /** The run's private temporary folder. */
  readonly tempDir: string;
}

export function cliEnv(input: CliEnvInput): Record<string, string> {
  const win = input.platform === 'win32';
  // Windows names are case-insensitive (`Path`, `PATH`): look them up that way there.
  const lookup = new Map<string, string>();
  for (const [name, value] of Object.entries(input.source)) {
    if (typeof value !== 'string') continue;
    lookup.set(win ? name.toUpperCase() : name, value);
  }
  const env: Record<string, string> = {};
  const keep = (name: string) => {
    const value = lookup.get(win ? name.toUpperCase() : name);
    if (value === undefined || value === '' || /[\0\r\n]/.test(value)) return;
    env[name] = value;
  };
  for (const name of COMMON) keep(name);
  for (const name of win ? WINDOWS : POSIX) keep(name);
  for (const name of ROUTE_KEEP[input.route]) keep(name);
  if (win) {
    env['USERPROFILE'] = input.home;
    env['TEMP'] = input.tempDir;
    env['TMP'] = input.tempDir;
  } else {
    env['HOME'] = input.home;
    env['TMPDIR'] = input.tempDir;
  }
  env['NO_COLOR'] = '1';
  env['TERM'] = 'dumb';
  Object.assign(env, ROUTE_SET[input.route]);
  return env;
}
