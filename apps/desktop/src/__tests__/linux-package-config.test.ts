// Spec: specs/linux-package.spec.ts · Acceptance: specs/linux-package.feature.md (Forge configuration)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FuseV1Options } from '@electron/fuses';
import type { MakerBase } from '@electron-forge/maker-base';
import type { ForgeArch } from '@electron-forge/shared-types';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { describe, expect, test } from 'vitest';
import {
  LINUX_APPIMAGE_RUNTIME,
  LINUX_ARCHS,
  LINUX_DEB_OPTIONS,
  LINUX_DESKTOP_CATEGORIES,
  LINUX_EXECUTABLE_NAME,
  LINUX_ICON_FILE,
  LINUX_LICENSE,
  LINUX_PACKAGE_NAME,
  linuxArtifacts,
  linuxDebVersion,
} from '@app/specs/linux-package.spec';
import { PACKAGED_FUSES } from '@app/specs/macos-package.spec';
import { makeForgeConfig } from '../../forge.config';
import { appImageRuntime } from '../../linux-makers';

type PackageJson = { license: string; scripts: Record<string, string> };
const readPackageJson = (relative: string) => JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8')) as PackageJson;
const packageJson = readPackageJson('../../package.json');
const rootPackageJson = readPackageJson('../../../../package.json');

type MakerInfo = { platforms: string[]; config: { options?: Record<string, unknown> } & Record<string, unknown> };

/** The makers that target linux, by name, with their config for `arch`. */
async function linuxMakerConfigs(arch: ForgeArch): Promise<Map<string, MakerInfo>> {
  const result = new Map<string, MakerInfo>();
  for (const maker of (makeForgeConfig({}).makers ?? []) as MakerBase<Record<string, unknown>>[]) {
    if (!maker.platforms.includes('linux')) continue;
    await maker.prepareConfig(arch);
    result.set(maker.name, { platforms: maker.platforms, config: maker.config });
  }
  return result;
}

describe('forge config (Linux packages)', () => {
  test('makes-zip-deb-and-appimage', async () => {
    const byName = await linuxMakerConfigs('x64');
    expect([...byName.keys()].sort()).toEqual(['AppImage', 'deb', 'zip']);
    expect(byName.get('deb')?.platforms).toEqual(['linux']);
    expect(byName.get('AppImage')?.platforms).toEqual(['linux']);
  });

  test('deb-options-as-specified', async () => {
    const deb = (await linuxMakerConfigs('x64')).get('deb');
    const icon = path.resolve(fileURLToPath(new URL('../..', import.meta.url)), LINUX_ICON_FILE);
    // Exactly the spec's options: in particular no `scripts` (no maintainer scripts).
    expect(deb?.config).toEqual({ options: { ...LINUX_DEB_OPTIONS, categories: [...LINUX_DESKTOP_CATEGORIES], icon } });
    expect(deb?.config.options).not.toHaveProperty('scripts');
    expect(readFileSync(icon).subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(packageJson.license).toBe(LINUX_LICENSE);
  });

  test.each(LINUX_ARCHS)('appimage-options-as-specified (%s)', async (arch) => {
    const appImage = (await linuxMakerConfigs(arch)).get('AppImage');
    const icon = path.resolve(fileURLToPath(new URL('../..', import.meta.url)), LINUX_ICON_FILE);
    expect(appImage?.config.options).toEqual({
      name: LINUX_PACKAGE_NAME,
      bin: LINUX_EXECUTABLE_NAME,
      categories: [...LINUX_DESKTOP_CATEGORIES],
      icon,
      runtime: LINUX_APPIMAGE_RUNTIME[arch].url,
    });
    // A dated release, never the moving `continuous` tag.
    expect(LINUX_APPIMAGE_RUNTIME[arch].url).toMatch(/^https:\/\/github\.com\/AppImage\/type2-runtime\/releases\/download\/\d{8}\//);
  });

  test('appimage-runtime-fails-closed', async () => {
    // An arch without a pinned runtime fails the make instead of using the maker's moving default.
    for (const arch of ['arm64', 'armv7l', 'ia32'] as const) {
      expect(() => appImageRuntime(arch), arch).toThrow(/no pinned AppImage runtime for/);
      await expect(linuxMakerConfigs(arch), arch).rejects.toThrow(/no pinned AppImage runtime for/);
    }
    for (const arch of LINUX_ARCHS) expect(appImageRuntime(arch)).toBe(LINUX_APPIMAGE_RUNTIME[arch].url);
    expect(() => appImageRuntime('toString')).toThrow(/no pinned AppImage runtime for/);
  });

  test('linux-fuses-unchanged', async () => {
    const plugin = makeForgeConfig({}).plugins?.find((p) => p instanceof FusesPlugin);
    if (!(plugin instanceof FusesPlugin)) throw new Error('no FusesPlugin');
    const config = plugin.fusesConfig as unknown as Record<string, unknown>;
    const fuses = Object.fromEntries(
      Object.entries(config)
        .filter(([key]) => /^\d+$/.test(key))
        .map(([key, value]) => [FuseV1Options[Number(key)], value]),
    );
    expect(fuses).toEqual(PACKAGED_FUSES);

    const commands: string[][] = [];
    const withRecorder = makeForgeConfig({}, (command, args) => void commands.push([command, ...args]));
    const outputPaths = [`/out/${LINUX_PACKAGE_NAME}-linux-x64`];
    await withRecorder.hooks?.postPackage?.({} as never, { platform: 'linux', arch: 'x64', outputPaths });
    expect(commands).toEqual([]);
  });

  test('linux-scripts', () => {
    expect(packageJson.scripts['make:linux']).toBe(`electron-forge make --platform linux --arch ${LINUX_ARCHS.join(',')}`);
    expect(packageJson.scripts['verify:linux']).toBe('node scripts/verify-linux-package.mjs');
    expect(rootPackageJson.scripts['make:linux']).toBe('pnpm --filter @app/desktop make:linux');
    expect(rootPackageJson.scripts['verify:linux']).toBe('pnpm --filter @app/desktop verify:linux');
  });

  test('linux-deb-version', () => {
    expect(linuxDebVersion('0.1.0')).toBe('0.1.0');
    expect(linuxDebVersion('0.1.0-alpha.1')).toBe('0.1.0~alpha.1');
    expect(linuxDebVersion('1.2.3-beta.2')).toBe('1.2.3~beta.2');
    expect(linuxArtifacts('0.1.0-alpha.1', 'x64')).toEqual({
      packaged: `${LINUX_PACKAGE_NAME}-linux-x64`,
      zip: `make/zip/linux/x64/${LINUX_PACKAGE_NAME}-linux-x64-0.1.0-alpha.1.zip`,
      deb: `make/deb/x64/${LINUX_PACKAGE_NAME}_0.1.0~alpha.1_amd64.deb`,
      appImage: `make/AppImage/x64/${LINUX_PACKAGE_NAME}-0.1.0-alpha.1-x64.AppImage`,
    });
  });
});
