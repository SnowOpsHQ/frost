// specs/engine-updates.feature.md. Main owns the installation type, paths and restart capability.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import { renameOver, syncDirectoryOf } from '../durable';
import { access, constants, lstat, mkdtemp, open, readFile, rename, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { LINUX_APPIMAGE_APP_DIR, LINUX_DEB_APP_DIR } from '@app/specs/linux-package.spec';
import { winArtifacts } from '@app/specs/windows-package.spec';
import { updatePlatformKey, type UpdateArtifact, type UpdatePlatform } from '@app/specs/update-manifest.spec';

export interface StagingInput {
  readonly file: string;
  readonly version: string;
  readonly artifact: UpdateArtifact;
  readonly signal: AbortSignal;
}
/** Staging read the download again and it is not the signed one any more: its check failed, not the install. */
export class UpdateChangedError extends Error {}
export type StageUpdate = (input: StagingInput) => Promise<() => void>;
type Updater = Pick<Electron.AutoUpdater, 'setFeedURL' | 'checkForUpdates' | 'quitAndInstall'> & Pick<NodeJS.EventEmitter, 'once' | 'removeListener'>;
interface Installation {
  platformKey: UpdatePlatform | null;
  stage?: StageUpdate;
}

// Keep one private snapshot for both reads Squirrel.Windows makes. In particular, do not reopen
// a mutable userData path between verification and the installer's request.
async function verifiedBytes({ file, artifact, signal }: StagingInput): Promise<Buffer> {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size !== artifact.size) throw new UpdateChangedError('Update size changed');
    const bytes = Buffer.allocUnsafe(artifact.size);
    let offset = 0;
    while (offset < bytes.length) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw new UpdateChangedError('Incomplete update');
      offset += bytesRead;
    }
    if (createHash('sha256').update(bytes).digest('hex') !== artifact.sha256) throw new UpdateChangedError('Update digest changed');
    return bytes;
  } finally {
    await handle.close();
  }
}

/** Squirrel needs a feed. This short-lived adapter has no remote requests, redirects or arbitrary file routes. */
export async function stageNative(input: StagingInput, platform: 'darwin' | 'win32', updater: Updater): Promise<() => void> {
  const bytes = await verifiedBytes(input);
  const { signal, version, artifact } = input;
  const win = platform === 'win32';
  const base = '/' + randomUUID();
  const name = win ? path.posix.basename(winArtifacts(version, 'x64').nupkg) : 'frost.zip';
  // Squirrel requires SHA-1 in RELEASES. Trust comes from the signed SHA-256 above.
  const releases = win ? `${createHash('sha1').update(bytes).digest('hex')} ${name} ${bytes.length}\n` : '';
  let origin = '';
  const server = createServer((req, res) => {
    const route = req.url?.split('?')[0];
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET' && 'http://' + req.headers.host === origin) {
      if (route === (win ? base + '/RELEASES' : base)) {
        res.setHeader('Content-Type', win ? 'text/plain' : 'application/json');
        res.end(win ? releases : JSON.stringify({ url: origin + base + '/' + name, name: version, size: bytes.length, sha256: artifact.sha256 }));
        return;
      }
      if (route === base + '/' + name) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length });
        res.end(bytes);
        return;
      }
    }
    res.writeHead(404).end();
  });
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      updater.removeListener('update-downloaded', ready);
      updater.removeListener('update-not-available', fail);
      updater.removeListener('error', fail);
      server.close();
      server.closeAllConnections();
      if (ok) resolve();
      else reject(new Error('Native staging failed'));
    };
    const ready = () => finish(true);
    const fail = () => finish(false);
    const timer = setTimeout(fail, 5 * 60_000);
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (signal.aborted || !address || typeof address === 'string') return fail();
      origin = 'http://127.0.0.1:' + address.port;
      signal.addEventListener('abort', fail, { once: true });
      updater.once('error', fail);
      updater.once('update-not-available', fail);
      updater.once('update-downloaded', ready);
      try {
        updater.setFeedURL({ url: origin + base + (win ? '/' : '') });
        updater.checkForUpdates();
      } catch {
        fail();
      }
    });
  });
  return () => updater.quitAndInstall();
}

/** Stage on the destination filesystem. Never fall back to truncating the running image. */
export async function replaceAppImage(input: StagingInput, image: string, original: Stats): Promise<void> {
  const dir = await mkdtemp(path.join(path.dirname(image), '.frost-update-'));
  const temp = path.join(dir, 'frost.AppImage');
  try {
    const file = await open(temp, 'wx+', 0o600);
    try {
      const source = await open(input.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const info = await source.stat();
        if (!info.isFile() || info.size !== input.artifact.size) throw new UpdateChangedError('Update size changed');
        await file.writeFile(source.createReadStream({ end: info.size - 1 }), { signal: input.signal });
      } finally {
        await source.close();
      }
      const hash = createHash('sha256');
      for await (const chunk of file.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
      if (hash.digest('hex') !== input.artifact.sha256) throw new UpdateChangedError('Update digest changed');
      await file.chmod(original.mode & 0o755);
      await file.sync();
    } finally {
      await file.close();
    }
    const current = await lstat(image);
    if (!current.isFile() || current.uid !== process.getuid?.() || current.dev !== original.dev || current.ino !== original.ino || current.ctimeMs !== original.ctimeMs) {
      throw new Error('AppImage changed');
    }
    input.signal.throwIfAborted();
    await renameOver({ rename }, temp, image);
    await syncDirectoryOf({ open }, image);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

interface AppImageApp {
  once(event: 'quit', listener: () => void): unknown;
  releaseSingleInstanceLock(): void;
  quit(): void;
}

// Electron's Linux relauncher sets no_new_privs, which prevents fusermount from mounting
// the new image. Launch directly on final quit, after the will-quit session flush has finished.
export function relaunchAppImage(app: AppImageApp, image: string, log: (message: string) => void): void {
  app.once('quit', () => {
    app.releaseSingleInstanceLock();
    const failed = () => log('Could not reopen the updated AppImage');
    try {
      const child = spawn(image, [], { detached: true, shell: false, stdio: 'ignore' });
      child.once('error', failed);
      child.unref();
    } catch {
      failed();
    }
  });
  app.quit();
}

// Explorer can drop the initial selection while loading a new folder. Repeating the reveal
// opens a second window. Select in the loaded view instead (specs/update-client.feature.md).
const selectInExplorer = `
$file = $env:FROST_UPDATE_FILE
$folder = [IO.Path]::GetDirectoryName($file)
$shell = New-Object -ComObject Shell.Application
for ($i = 0; $i -lt 20; $i++) {
  foreach ($window in $shell.Windows()) {
    $view = $window.Document
    if ($window.Busy -or $view.Folder.Self.Path -ne $folder) { continue }
    $item = $view.Folder.ParseName([IO.Path]::GetFileName($file))
    if ($item.Path -eq $file) {
      $view.SelectItem($item, 29) # select, deselect others, ensure visible, focus
      return
    }
  }
  Start-Sleep -Milliseconds 100
}`;

export function revealWindowsUpdate(shell: Pick<Electron.Shell, 'showItemInFolder'>, file: string): void {
  shell.showItemInFolder(file);
  const root = process.env['SystemRoot'];
  if (!root || !path.win32.isAbsolute(root)) return;
  const exe = path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Keep the path out of the command. A machine without PowerShell still gets the normal reveal.
  try {
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', selectInExplorer], {
      env: { ...process.env, FROST_UPDATE_FILE: file },
      shell: false, windowsHide: true, stdio: 'ignore', timeout: 15_000,
    });
    child.once('error', () => {});
    child.unref();
  } catch {
    // Selection is best effort.
  }
}

interface InstallDeps {
  readonly isPackaged: boolean;
  readonly platform: string;
  readonly arch: string;
  readonly execPath: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly updater?: Updater;
  readonly relaunch?: (image: string) => void;
}

export async function selectInstall({ isPackaged, platform, arch, execPath, env, updater, relaunch }: InstallDeps): Promise<Installation> {
  const platformKey = updatePlatformKey(platform, arch);
  const manual = { platformKey };
  if (!isPackaged || !platformKey) return manual;
  try {
    if (platformKey === 'darwin-arm64' && updater && !execPath.startsWith('/Volumes/') && !execPath.includes('/AppTranslocation/')) {
      return { platformKey, stage: (input) => stageNative(input, 'darwin', updater) };
    }
    if (platformKey === 'win32-x64' && updater && env.LOCALAPPDATA) {
      const root = path.win32.join(env.LOCALAPPDATA, 'frost');
      const folder = path.win32.dirname(execPath);
      if (path.win32.relative(root, path.win32.dirname(folder)) !== '' || !/^app-\d/.test(path.win32.basename(folder))) return manual;
      if (!(await lstat(path.win32.join(root, 'Update.exe'))).isFile()) return manual;
      return { platformKey: 'win32-x64-squirrel', stage: (input) => stageNative(input, 'win32', updater) };
    }
    if (platformKey !== 'linux-x64') return manual;
    if (execPath === path.posix.join(LINUX_DEB_APP_DIR, 'frost')) return { platformKey: 'linux-x64-deb' };
    const { APPIMAGE: image, APPDIR: mount } = env;
    if (!image || !mount || !relaunch || !path.isAbsolute(image) || !path.isAbsolute(mount) ||
        !image.endsWith('.AppImage') || execPath !== path.join(mount, LINUX_APPIMAGE_APP_DIR, 'frost')) return manual;
    // An inherited APPIMAGE alone must never authorize replacing a file. Match the actual FUSE
    // mount of this executable, the runtime's source name and a user-owned, writable regular file.
    const mounts = await readFile('/proc/self/mountinfo', 'utf8');
    if (!mounts.split('\n').some((line) => line.split(' ')[4] === mount && line.includes(' - fuse.' + path.basename(image) + ' '))) return manual;
    const info = await lstat(image);
    if (!info.isFile() || info.uid !== process.getuid?.() || info.uid === 0 || !(info.mode & 0o100) || info.nlink !== 1) return manual;
    await access(image, constants.W_OK);
    await access(path.dirname(image), constants.W_OK);
    return { platformKey, stage: async (input) => {
      await replaceAppImage(input, image, info);
      return () => relaunch(image);
    } };
  } catch {
    return manual;
  }
}
