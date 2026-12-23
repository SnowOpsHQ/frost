// Acceptance: specs/engine-updates.feature.md (native-handoff, appimage-replacement, appimage-relaunch)
import { ChildProcess, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UpdateChangedError, stageNative, replaceAppImage, relaunchAppImage, revealWindowsUpdate, selectInstall, type StagingInput } from '../install';
import { sha256Hex } from './fake-feed';

vi.mock('node:child_process', { spy: true });

const bytes = Buffer.from('a verified release');
const artifact = { size: bytes.length, sha256: sha256Hex(bytes), url: 'https://example.org/package' };
let dir: string;
let input: StagingInput;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'frost-stage-'));
  input = { artifact, file: path.join(dir, 'download'), version: '1.2.3-alpha.4', signal: new AbortController().signal };
  await writeFile(input.file, bytes);
});
afterEach(async () => rm(dir, { recursive: true, force: true }));

test.each(['darwin', 'win32'] as const)('native-handoff %s', async (platform) => {
  let announce!: (value: string) => void;
  const feed = new Promise<string>((resolve) => { announce = resolve; });
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL: ({ url }: { url: string }) => announce(url),
    checkForUpdates: vi.fn(), quitAndInstall: vi.fn(),
  });
  const staged = stageNative(input, platform, updater);
  const url = await feed;
  expect(new URL(url).hostname).toBe('127.0.0.1');
  expect((await fetch(new URL('/RELEASES', url))).status).toBe(404);
  const win = platform === 'win32';
  const metadata = await fetch(win ? new URL('RELEASES?id=frost', url) : url);
  const name = 'frost-1.2.3-alpha4-full.nupkg';
  let file: string;
  if (win) {
    expect((await metadata.text()).trim()).toBe(`${createHash('sha1').update(bytes).digest('hex')} ${name} ${bytes.length}`);
    file = new URL(name, url).href;
  } else {
    const json = await metadata.json();
    expect(json).toMatchObject({ size: bytes.length, sha256: artifact.sha256 });
    file = json.url;
  }
  // A path swap after verification cannot change the bytes Squirrel reads.
  await writeFile(input.file, 'changed');
  expect(Buffer.from(await (await fetch(file)).arrayBuffer())).toEqual(bytes);
  updater.emit('update-downloaded');
  const restart = await staged;
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  restart();
  expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  await expect(fetch(url)).rejects.toThrow();
  // Another size, or the same size with other bytes: its own check failed, which it says apart from any other failure.
  await expect(stageNative(input, platform, updater)).rejects.toThrow(UpdateChangedError);
  await writeFile(input.file, Buffer.alloc(bytes.length));
  await expect(stageNative(input, platform, updater)).rejects.toThrow(UpdateChangedError);
  expect(updater.checkForUpdates).toHaveBeenCalledOnce();
});

test('native-handoff fails closed and closes the endpoint on native rejection', async () => {
  let url = '';
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL: (feed: { url: string }) => { url = feed.url; },
    checkForUpdates: () => updater.emit('error', new Error('untrusted bundle')), quitAndInstall: vi.fn(),
  });
  await expect(stageNative(input, 'darwin', updater)).rejects.not.toBeInstanceOf(UpdateChangedError);
  await expect(fetch(url)).rejects.toThrow();
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
});

test.skipIf(process.platform !== 'linux')('appimage-replacement', async () => {
  const target = path.join(dir, 'frost.AppImage');
  await writeFile(target, 'old', { mode: 0o755 });
  const original = await stat(target);
  for (const tampered of ['tampered', Buffer.alloc(bytes.length)]) {
    await writeFile(input.file, tampered);
    await expect(replaceAppImage(input, target, original)).rejects.toThrow(UpdateChangedError);
  }
  expect(await readFile(target, 'utf8')).toBe('old');
  await writeFile(input.file, bytes);
  await replaceAppImage(input, target, original);
  expect(await readFile(target)).toEqual(bytes);
  expect((await stat(target)).mode & 0o777).toBe(0o755);
  await expect(replaceAppImage(input, target, original)).rejects.toThrow();
  const link = path.join(dir, 'link.AppImage');
  await symlink(target, link);
  await expect(replaceAppImage(input, link, await stat(target))).rejects.toThrow();
});

test('appimage-relaunch waits for final quit and releases the profile before launching once', () => {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn(), releaseSingleInstanceLock: vi.fn() });
  const image = '/home/user/My Apps/frost.AppImage';
  const child = new ChildProcess();
  vi.mocked(spawn).mockReturnValueOnce(child);
  relaunchAppImage(app, image, vi.fn());
  expect(app.quit).toHaveBeenCalledOnce();
  app.emit('will-quit'); // Session flush can hold this event and quit again.
  expect(app.releaseSingleInstanceLock).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  app.emit('quit');
  app.emit('quit');
  expect(app.releaseSingleInstanceLock).toHaveBeenCalledBefore(vi.mocked(spawn));
  expect(spawn).toHaveBeenCalledExactlyOnceWith(image, [], { detached: true, shell: false, stdio: 'ignore' });
  expect(child.unref).toHaveBeenCalledOnce();
});

// specs/update-client.feature.md — windows-selects-installer
test('windows-selects-installer reveals once and keeps the path out of the selection command', () => {
  const shell = { showItemInFolder: vi.fn() };
  const file = "C:\\Work, O'Brien & $(test)\\updates\\frost.exe";
  const child = new ChildProcess();
  vi.mocked(spawn).mockReturnValueOnce(child);
  vi.stubEnv('SystemRoot', 'C:\\Windows');
  try {
    revealWindowsUpdate(shell, file);
  } finally {
    vi.unstubAllEnvs();
  }
  const [exe, args, options] = vi.mocked(spawn).mock.lastCall!;
  expect(exe).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  expect(args.join(' ')).not.toContain(file);
  expect(options).toMatchObject({ shell: false, env: { FROST_UPDATE_FILE: file } });
  child.emit('error', new Error('blocked'));
  expect(shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(file);
});

test('selects matching manual packages outside eligible installations', async () => {
  const deps = { arch: 'x64', env: {}, execPath: '/usr/lib/frost/frost', isPackaged: true, platform: 'linux' };
  expect(await selectInstall(deps)).toEqual({ platformKey: 'linux-x64-deb' });
  expect(await selectInstall({ ...deps, platform: 'win32' })).toEqual({ platformKey: 'win32-x64' });
  expect(await selectInstall({ ...deps, isPackaged: false })).toEqual({ platformKey: 'linux-x64' });
});
