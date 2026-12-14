// specs/macos-package.feature.md — Local distribution on an Apple Silicon Mac
import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { notarize } from '@electron/notarize';
import { makeForgeConfig } from '../../forge.config';
import { verifyMacDistribution } from '../../mac-distribution';

vi.mock('@electron/notarize', () => ({ notarize: vi.fn() }));

const identity = 'Developer ID Application: Example (TEAM123456)';
const release = { FROST_MAC_BUILD: 'release', APPLE_SIGNING_IDENTITY: identity, APPLE_NOTARY_PROFILE: 'frost' };
const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

describe('macOS distribution', () => {
  test('signed-build-requires-developer-id', () => {
    for (const FROST_MAC_BUILD of ['sign', 'release']) {
      for (const APPLE_SIGNING_IDENTITY of [undefined, ' ', '-', 'Apple Development: Example (TEAM123456)']) {
        expect(() => makeForgeConfig({ ...release, FROST_MAC_BUILD, APPLE_SIGNING_IDENTITY })).toThrow(/APPLE_SIGNING_IDENTITY/);
      }
    }
    expect(scripts['sign:mac']).toBe('FROST_MAC_BUILD=sign electron-forge package --platform darwin --arch arm64');
    const config = makeForgeConfig({ ...release, FROST_MAC_BUILD: 'sign' });
    expect(config.packagerConfig?.osxSign).toMatchObject({ identity, continueOnError: false });
    expect(config.packagerConfig?.osxNotarize).toBeUndefined();
  });

  test('release-requires-notary-profile', () => {
    for (const APPLE_NOTARY_PROFILE of [undefined, ' ']) {
      expect(() => makeForgeConfig({ ...release, APPLE_NOTARY_PROFILE })).toThrow(/APPLE_NOTARY_PROFILE/);
    }
    const config = makeForgeConfig(release);
    expect(config.packagerConfig?.osxSign).toMatchObject({ identity, continueOnError: false });
    expect(config.packagerConfig?.osxNotarize).toEqual({ keychainProfile: 'frost' });
  });

  test('release-uses-temporary-keychain', async () => {
    const credentials = { keychainProfile: 'frost', keychain: '/runner temp/signing.keychain-db' };
    const config = makeForgeConfig({ ...release, APPLE_NOTARY_KEYCHAIN: credentials.keychain }, vi.fn());
    expect(config.packagerConfig?.osxNotarize).toEqual(credentials);
    const mock = vi.mocked(notarize);
    await config.hooks?.postMake?.({} as never, [{ artifacts: ['/a.dmg'], platform: 'darwin', arch: 'arm64', packageJSON: {} }]);
    expect(mock).toHaveBeenCalledWith({ appPath: '/a.dmg', ...credentials });
    mock.mockClear();
  });

  test('release-signs-and-notarizes-dmg', async () => {
    const run = vi.fn();
    const postMake = async (env: NodeJS.ProcessEnv, artifacts: string[]) =>
      makeForgeConfig(env, run).hooks?.postMake?.({} as never, [{ artifacts, platform: 'darwin', arch: 'arm64', packageJSON: {} }]);
    await postMake({}, ['/a.dmg']);
    await postMake({ ...release, FROST_MAC_BUILD: 'sign' }, ['/a.dmg']);
    await expect(postMake(release, ['/a.zip'])).rejects.toThrow(/DMG/);
    await expect(postMake(release, ['/a.dmg', '/b.dmg'])).rejects.toThrow(/DMG/);
    expect(run).not.toHaveBeenCalled();
    await postMake(release, ['/a.zip', '/a.dmg']);
    expect(run).toHaveBeenCalledWith('codesign', ['--force', '--sign', identity, '--timestamp', '/a.dmg']);
    expect(notarize).toHaveBeenCalledExactlyOnceWith({ appPath: '/a.dmg', keychainProfile: 'frost' });
    expect(run).toHaveBeenCalledBefore(vi.mocked(notarize));
    run.mockImplementationOnce(() => { throw new Error('signing failed'); });
    await expect(postMake(release, ['/a.dmg'])).rejects.toThrow('signing failed');
    expect(notarize).toHaveBeenCalledTimes(1);
    vi.mocked(notarize).mockRejectedValueOnce(new Error('notary failed'));
    await expect(postMake(release, ['/a.dmg'])).rejects.toThrow('notary failed');
  });

  test('release-verifies-downloads', () => {
    expect(scripts['release:mac']).toBe('FROST_MAC_BUILD=release pnpm make:mac && pnpm verify:mac --release');
    const details = ['CodeDirectory flags=0x10000(runtime)', 'Authority=' + identity, 'TeamIdentifier=TEAM123456', 'Timestamp=Today'].join('\n');
    const run = vi.fn(() => details);
    verifyMacDistribution('/frost.app', identity, run);
    expect(run).toHaveBeenCalledWith('xcrun', ['stapler', 'validate', '/frost.app']);
    expect(run).toHaveBeenCalledWith('spctl', ['--assess', '--type', 'execute', '--verbose=4', '/frost.app']);
    verifyMacDistribution('/frost.dmg', identity, run);
    expect(run).toHaveBeenCalledWith('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', '/frost.dmg']);
    for (const invalid of ['Signature=adhoc', ...['runtime', 'Timestamp=', 'TeamIdentifier=', 'Example'].map((s) => details.replace(s, 'bad'))]) {
      expect(() => verifyMacDistribution('/frost.app', identity, () => invalid)).toThrow();
    }
    for (const failure of ['xcrun', 'spctl']) {
      expect(() => verifyMacDistribution('/frost.app', identity, (command) => {
        if (command === failure) throw new Error(failure);
        return details;
      })).toThrow(failure);
    }
  });
});
