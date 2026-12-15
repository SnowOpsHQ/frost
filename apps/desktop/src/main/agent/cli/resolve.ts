import path from 'node:path';

// Finding a route's executable (acceptance `specs/agent-cli-launcher.feature.md`, Finding the
// program). Only the fixed name from `CLI_EXECUTABLES` is looked up, only in absolute folders:
// main's `PATH`, then a fixed list of per-user install folders that a desktop app's `PATH` often
// lacks (a macOS app opened from Finder gets `/usr/bin:/bin:/usr/sbin:/sbin`). Nothing is started.

export interface CliSearchInput {
  /** `PATH` as main has it. */
  readonly pathEnv: string;
  readonly platform: NodeJS.Platform;
  /** The user's home folder (absolute), for the per-user install folder. */
  readonly home: string;
}

const pathFor = (platform: NodeJS.Platform) => (platform === 'win32' ? path.win32 : path.posix);

/** The folders searched, in order, each absolute and listed once. */
export function cliSearchFolders(input: CliSearchInput): string[] {
  const win = input.platform === 'win32';
  const p = pathFor(input.platform);
  const folders = input.pathEnv.split(win ? ';' : ':');
  if (p.isAbsolute(input.home)) folders.push(p.join(input.home, '.local', 'bin'));
  if (input.platform === 'darwin') folders.push('/opt/homebrew/bin', '/usr/local/bin');
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const folder of folders) {
    if (!p.isAbsolute(folder) || /[\0\r\n]/.test(folder) || folder.includes(p.delimiter)) continue;
    const key = win ? folder.toLowerCase() : folder;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(folder);
  }
  return kept;
}

/**
 * The first `name` (on Windows `name.exe`: a `.cmd` or `.bat` needs a shell, which frost never
 * uses) in `folders` that `isExecutable` accepts, as an absolute path; `null` when none.
 */
export async function resolveCliExecutable(
  name: string,
  folders: readonly string[],
  platform: NodeJS.Platform,
  isExecutable: (file: string) => Promise<boolean>,
): Promise<string | null> {
  if (name === '' || /[\\/]/.test(name)) return null;
  const p = pathFor(platform);
  const file = platform === 'win32' ? `${name}.exe` : name;
  for (const folder of folders) {
    if (!p.isAbsolute(folder)) continue;
    const candidate = p.join(folder, file);
    let ok = false;
    try {
      ok = await isExecutable(candidate);
    } catch {
      ok = false;
    }
    if (ok) return candidate;
  }
  return null;
}
