// Acceptance: specs/engine-updates.feature.md (engine-dependency)
import { expect, test } from 'vitest';

// @ts-expect-error Plain ESM release script, exercised directly.
import { apiHeaders, assetNames, buildManifest, engineLag, releaseTargets } from '../../../../scripts/engine-updates.mjs';
import { read } from './workflow-text';

test('engine-dependency', async () => {
  const { compareVersions } = await import('../main/update/manifest');
  const files = ['apps/desktop/package.json', 'packages/ipc-contract/package.json'];
  const pins = files.map((file) => JSON.parse(read(file)).devDependencies.electron);
  expect(pins[0]).toMatch(/^\d+\.\d+\.\d+$/);
  expect(compareVersions(pins[0], '45.8.2')).toBeGreaterThanOrEqual(0);
  expect(pins[1]).toBe(pins[0]);
  expect(read('pnpm-lock.yaml').match(/^  electron@[\d.]+:$/gm)).toEqual([`  electron@${pins[0]}:`]);
  const monitor = read('.github/dependabot.yml');
  expect(monitor).toContain('dependency-name: "electron"');
  expect(monitor).toMatch(/cronjob: "\d+ \d+ \* \* \*"/);
});

// Acceptance: specs/engine-updates.feature.md (release-feed, engine-watch)
test('release-feed', () => {
  const version = '1.2.3-beta.5';
  const files = Object.values(assetNames(version)) as string[];
  expect(files).toContain('frost-1.2.3-beta5-full.nupkg');
  expect(files).toContain('frost_1.2.3.beta.5_amd64.deb');
  const sha = 'a'.repeat(64);
  const checksums = files.map((name) => `${sha}  ${name}\n`).join('');
  const assets = files.map((name) => ({
    name, browser_download_url: `https://github.com/SnowOpsHQ/frost/releases/download/v${version}/${name}`,
    state: 'uploaded', size: 123, digest: `sha256:${sha}`,
  }));
  const release = { tag_name: 'v' + version, prerelease: true, draft: false, assets };
  const build = (changes = {}, sums = checksums) => buildManifest({ version, title: 'Fix' }, { ...release, ...changes }, sums, true);
  expect(build()).toMatchObject({ version, minimumVersion: version, rolloutPercent: 100, artifacts: {
    'win32-x64-squirrel': { size: 123, sha256: sha }, 'linux-x64-deb': { size: 123 },
  } });
  expect(() => build({ draft: true })).toThrow();
  expect(() => build({ prerelease: false })).toThrow();
  expect(() => build({ assets: assets.filter(({ name }) => !name.endsWith('.nupkg')) })).toThrow();
  expect(() => build({}, checksums.replace(sha, '0'.repeat(64)))).toThrow();
  assets[0]!.browser_download_url = 'https://example.org/other';
  expect(() => build()).toThrow();
});

test('channel-renewal', async () => {
  const { compareVersions } = await import('../main/update/manifest');
  const preview = { tag_name: 'v1.1.0-alpha.1', prerelease: true };
  const stable = { tag_name: 'v1.0.0', prerelease: false };
  const next = { tag_name: 'v1.1.0', prerelease: false };
  expect(releaseTargets([preview], compareVersions)).toEqual({ preview });
  expect(releaseTargets([stable, preview, { ...next, draft: true }], compareVersions)).toEqual({ preview, stable });
  expect(releaseTargets([preview, next, stable], compareVersions)).toEqual({ preview: next, stable: next });
});

test('engine-watch', () => {
  const now = Date.parse('2026-11-15T12:00Z');
  const registry = { 'dist-tags': { latest: '45.1.0' }, time: { '45.1.0': '2026-11-13T10:30Z' } };
  expect(engineLag('45.0.0', registry, now)).toMatchObject({ latest: '45.1.0', hours: 49 });
  expect(engineLag('45.1.0', registry, now)).toBeNull();
  const workflow = read('.github/workflows/engine-watch.yml');
  expect(workflow).toContain('contents: read');
  expect(workflow).not.toMatch(/secrets\.|: write/);
  expect(workflow).toMatch(/- run: node scripts\/engine-updates\.mjs --watch\n {8}env:\n {10}GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  // The token goes to the GitHub API and nowhere else.
  const api = 'https://api.github.com/repos/SnowOpsHQ/frost/releases?per_page=100&page=1';
  expect(apiHeaders(api, 'token')).toEqual({ authorization: 'Bearer token' });
  expect(apiHeaders(api, undefined)).toEqual({});
  expect(apiHeaders(api, '')).toEqual({});
  for (const url of ['https://registry.npmjs.org/electron', 'https://github.com/SnowOpsHQ/frost', 'http://api.github.com/', 'https://api.github.com.example.org/']) {
    expect(apiHeaders(url, 'token'), url).toEqual({});
  }
});

test('published feed matches the website release and the desktop trust root', async () => {
  const { verifyEnvelope } = await import('../main/update/manifest');
  const { updateFeedUrl } = await import('@app/specs/update-client.spec');
  const { version } = await import('../../../../website/src/lib/release');
  const route = new URL(updateFeedUrl(version)).pathname;
  const bytes = Buffer.from(read('website/public' + route));
  // The scheduled job tests real-time expiry. Historical builds stay reproducible.
  const { releasedAt } = JSON.parse(Buffer.from(JSON.parse(bytes.toString()).payload, 'base64').toString());
  const result = verifyEnvelope(bytes, { now: Date.parse(releasedAt) });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.manifest.version).toBe(version);
  for (const [key, name] of Object.entries(assetNames(version))) {
    expect(result.manifest.artifacts[key as keyof typeof result.manifest.artifacts]?.url)
      .toBe(`https://github.com/SnowOpsHQ/frost/releases/download/v${version}/${name}`);
  }
  expect(read('website/public/_headers')).toContain('/updates/*\n  Cache-Control: no-store');
});
