import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { notarize } from '@electron/notarize';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerZIP } from '@electron-forge/maker-zip';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion, type FuseV1Config } from '@electron/fuses';
import { linuxMakers } from './linux-makers.ts';
import { windowsMakers, windowsPackagerConfig } from './windows-makers.ts';
import { NOTICES_FILE } from './third-party-notices.ts';
import { libsqlPackageAfterCopy } from './libsql-packaging.ts';
import { PACKAGED_ASAR_UNPACK } from '@app/specs/sync-package.spec';
import { copyIntentRuntime } from './intent-runtime.ts';
import {
  APP_ICON_BASENAME,
  MAC_APP_CATEGORY,
  MAC_BUNDLE_ID,
  MAC_DEVELOPER_ID,
  MAC_DMG_FORMAT,
  MAC_ENTITLEMENTS,
  MAC_EXECUTABLE_NAME,
  MAC_ICON_FILE,
  MAC_PRODUCT_NAME,
  MAC_SIGNING_ENV,
  PACKAGED_FUSES,
} from '@app/specs/macos-package.spec';

type MacSigning = Pick<NonNullable<ForgeConfig['packagerConfig']>, 'osxSign' | 'osxNotarize'>;

// Ordinary development builds may fall back to ad-hoc. Explicit signing and release builds cannot.
export function macSigningFromEnv(env: NodeJS.ProcessEnv): MacSigning | null {
  const mode = env['FROST_MAC_BUILD'];
  const identity = env['APPLE_SIGNING_IDENTITY']?.trim();
  let osxNotarize: MacSigning['osxNotarize'];
  if (mode === 'sign' || mode === 'release') {
    if (!identity || !MAC_DEVELOPER_ID.test(identity)) {
      throw new Error('APPLE_SIGNING_IDENTITY must be the full Developer ID Application certificate name');
    }
    if (mode === 'release') {
      const keychainProfile = env['APPLE_NOTARY_PROFILE']?.trim();
      if (!keychainProfile) throw new Error('APPLE_NOTARY_PROFILE must name a notarytool Keychain profile');
      const keychain = env['APPLE_NOTARY_KEYCHAIN']?.trim();
      osxNotarize = keychain ? { keychainProfile, keychain } : { keychainProfile };
    }
  } else {
    const missing = MAC_SIGNING_ENV.filter((name) => !env[name]?.trim());
    if (missing.length > 0) {
      if (missing.length < MAC_SIGNING_ENV.length) {
        console.warn(`forge.config: ad-hoc signing; Developer ID signing also needs ${missing.join(', ')}`);
      }
      return null;
    }
    osxNotarize = {
      appleId: env['APPLE_ID'] ?? '',
      appleIdPassword: env['APPLE_APP_SPECIFIC_PASSWORD'] ?? '',
      teamId: env['APPLE_TEAM_ID'] ?? '',
    };
  }
  return {
    osxNotarize,
    osxSign: {
      identity,
      // A signing failure fails the build (Packager's default only warns).
      continueOnError: false,
      // Hardened runtime with only the entitlements V8 needs (osx-sign's defaults also request
      // camera, microphone, location, …).
      optionsForFile: () => ({ hardenedRuntime: true, entitlements: [...MAC_ENTITLEMENTS] }),
    },
  };
}

/** Runs a build tool synchronously; throws on a non-zero exit. */
export type RunCommand = (command: string, args: readonly string[]) => void;

const runCommand: RunCommand = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
};

export function makeForgeConfig(env: NodeJS.ProcessEnv = process.env, run: RunCommand = runCommand): ForgeConfig {
  const signing = macSigningFromEnv(env);
  const fuses = Object.fromEntries(
    Object.entries(PACKAGED_FUSES).map(([name, enabled]) => [FuseV1Options[name as keyof typeof FuseV1Options], enabled]),
  );

  return {
    packagerConfig: {
      name: MAC_PRODUCT_NAME,
      executableName: MAC_EXECUTABLE_NAME,
      appBundleId: MAC_BUNDLE_ID,
      appCategoryType: MAC_APP_CATEGORY,
      icon: path.resolve(import.meta.dirname, APP_ICON_BASENAME),
      darwinDarkModeSupport: true,
      // Only native files are unpacked, as they cannot be loaded from inside the archive: libSQL's
      // prebuild (specs/sync-package.spec.ts) and the intent runtime's binding and library
      // (intent-runtime.ts; specs/intent-classifier.feature.md, Packaging). All JS stays in app.asar.
      asar: { unpack: PACKAGED_ASAR_UNPACK },
      // The licenses of the bundled third-party packages (third-party-notices.ts), beside app.asar in
      // resources/ (specs/seo-speed.feature.md, Licenses). Relative to the app directory Forge runs in.
      extraResource: [NOTICES_FILE],
      ...windowsPackagerConfig(),
      ...signing,
    },
    rebuildConfig: {},
    hooks: {
      // Forge's Vite plugin packages only .vite/: copy the native runtimes into the app before the
      // ASAR is made, each with the target's binaries only. libSQL's runtime packages and prebuild
      // (libsql-packaging.ts), and the intent utility process's onnxruntime-node and
      // onnxruntime-common (intent-runtime.ts; specs/intent-classifier.feature.md, Packaging).
      packageAfterCopy: async (config, buildPath, electronVersion, platform, arch) => {
        await libsqlPackageAfterCopy(config, buildPath, electronVersion, platform, arch);
        copyIntentRuntime(buildPath, platform, arch);
      },
      // Forge has already notarized and stapled the app before either maker ran.
      // The disk image has its own signature and ticket.
      postMake: async (_config, results) => {
        const credentials = signing?.osxNotarize;
        if (!credentials || !('keychainProfile' in credentials)) return;
        const identity = typeof signing.osxSign === 'object' && signing.osxSign.identity;
        if (!identity) throw new Error('Missing macOS release signing identity');
        const images = results
          .filter((result) => result.platform === 'darwin')
          .flatMap((result) => result.artifacts)
          .filter((file) => file.endsWith('.dmg'));
        const [dmg] = images;
        if (!dmg || images.length !== 1) throw new Error('Expected exactly one macOS release DMG');
        run('codesign', ['--force', '--sign', identity, '--timestamp', dmg]);
        await notarize({ appPath: dmg, ...credentials });
      },
      // Packager rewrites Info.plist and renames the bundle after the fuse flip re-signed it, so
      // the bundle seal no longer matches (`codesign --verify --strict` fails). Without a real
      // identity, re-seal the finished .app ad-hoc (osxSign does this when signing for real).
      postPackage: async (_config, { platform, outputPaths }) => {
        if (signing !== null || platform !== 'darwin') return;
        for (const outputPath of outputPaths) {
          run('codesign', [
            '--sign',
            '-',
            '--force',
            '--deep',
            '--preserve-metadata=entitlements,requirements,flags,runtime',
            path.join(outputPath, `${MAC_PRODUCT_NAME}.app`),
          ]);
        }
      },
    },
    makers: [
      new MakerZIP({}, ['darwin', 'linux']),
      new MakerDMG({ format: MAC_DMG_FORMAT, icon: path.resolve(import.meta.dirname, MAC_ICON_FILE) }, ['darwin']),
      ...linuxMakers(),
      ...windowsMakers(),
    ],
    plugins: [
      new VitePlugin({
        // Object entries name the bundles (.vite/build/main.cjs, .vite/build/preload.cjs) so the two
        // `index.ts` entry files don't collide in the shared output dir. The SEO analysis worker is a
        // bundle of its own beside them (.vite/build/seo-analysis.cjs): main starts it with
        // `new Worker(path.join(__dirname, 'seo-analysis.cjs'))` (specs/seo-schema.feature.md).
        build: [
          { entry: { main: 'src/main/index.ts' }, config: 'vite.main.config.ts', target: 'main' },
          { entry: { 'seo-analysis': 'src/main/seo/analysis-worker.ts' }, config: 'vite.main.config.ts', target: 'main' },
          { entry: { preload: 'src/preload/index.ts' }, config: 'vite.preload.config.ts', target: 'preload' },
          // The floating view's own, smaller preload (.vite/build/floating.cjs; specs/floating-view.feature.md).
          { entry: { floating: 'src/preload/floating.ts' }, config: 'vite.preload.config.ts', target: 'preload' },
          // The intent utility process (.vite/build/intent-worker.cjs), forked by main with
          // utilityProcess.fork; onnxruntime-node stays external (specs/intent-classifier.feature.md).
          { entry: { 'intent-worker': 'src/workers/intent/index.ts' }, config: 'vite.intent.config.ts', target: 'main' },
          // The SERP analysis worker (.vite/build/serp-analysis.cjs; specs/serp-overlay.feature.md, Analysis).
          { entry: { 'serp-analysis': 'src/main/serp/serp-worker.ts' }, config: 'vite.main.config.ts', target: 'main' },
          { entry: { 'agent-runtime': 'src/main/agent/runtime-entry.ts' }, config: 'vite.main.config.ts', target: 'main' }, // the agent runtime's utility process (runtime-entry.ts)
        ],
        renderer: [{ name: 'main_window', config: 'vite.renderer.config.ts' }],
      }),
      // Applied at package time only (not to `electron-forge start`). Flipping fuses rewrites the
      // Electron binary; without a real signing identity it is re-signed ad-hoc right away, since
      // Apple Silicon kills arm64 code whose signature no longer matches (no-op off macOS). The
      // postPackage hook above re-seals the whole bundle anyway; this stays explicit (it is cheap)
      // so a valid signature never depends on that hook alone, e.g. if x64 / universal builds add
      // packaging steps between the flip and the final seal.
      new FusesPlugin({
        version: FuseVersion.V1,
        resetAdHocDarwinSignature: signing === null,
        ...fuses,
      } as FuseV1Config),
    ],
  };
}

export default makeForgeConfig();
