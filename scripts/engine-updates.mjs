// specs/engine-updates.feature.md. Prepare public data only. Signing is a separate offline step.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { linuxArtifacts } from '../specs/linux-package.spec.ts';
import { macArtifacts } from '../specs/macos-package.spec.ts';
import { winArtifacts } from '../specs/windows-package.spec.ts';
import { updateFeedUrl } from '../specs/update-client.spec.ts';
import { MAX_MANIFEST_LIFETIME_MS, VERSION_PATTERN } from '../specs/update-manifest.spec.ts';
import { repository, version } from '../website/src/lib/release.ts';

const DAY = 86_400_000;
const downloadBase = (v) => `${repository}/releases/download/v${v}/`;

export function assetNames(v) {
  const linux = linuxArtifacts(v, 'x64');
  const win = winArtifacts(v, 'x64');
  return {
    'darwin-arm64': path.posix.basename(macArtifacts(v, 'arm64').zip),
    'linux-x64': path.posix.basename(linux.appImage),
    'linux-x64-deb': path.posix.basename(linux.deb).replaceAll('~', '.'),
    'win32-x64': path.posix.basename(win.setupExe),
    // The bootstrap release predates publication of the full Squirrel package.
    ...(v === '0.1.0-alpha.3' ? {} : { 'win32-x64-squirrel': path.posix.basename(win.nupkg) }),
  };
}

export function buildManifest(note, release, sums, critical, now = Date.now()) {
  const v = note.version;
  assert(VERSION_PATTERN.test(v) && release.tag_name === 'v' + v && release.draft === false && release.prerelease === v.includes('-'), 'Unexpected release');
  const artifacts = {};
  for (const [platform, name] of Object.entries(assetNames(v))) {
    const url = downloadBase(v) + name;
    const asset = release.assets.find((a) => a.name === name);
    assert(asset?.state === 'uploaded' && asset.browser_download_url === url && Number.isSafeInteger(asset.size) && asset.size > 0, `Missing or incomplete ${name}`);
    const digest = /^sha256:([a-f0-9]{64})$/.exec(asset.digest)?.[1];
    const entries = sums.split(/\r?\n/).filter((line) => line.endsWith('  ' + name));
    assert(digest && entries.length === 1 && entries[0] === digest + '  ' + name, `Checksum mismatch for ${name}`);
    artifacts[platform] = { url, size: asset.size, sha256: digest };
  }
  return {
    format: 1, version: v, releasedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + MAX_MANIFEST_LIFETIME_MS).toISOString(),
    notes: note.title, rolloutPercent: 100, ...(critical ? { minimumVersion: v } : {}), artifacts,
  };
}

export function engineLag(shipped, registry, now = Date.now()) {
  const latest = registry['dist-tags'].latest;
  if (shipped === latest) return null;
  const since = registry.time[latest];
  assert(Number.isFinite(Date.parse(since)), 'Missing Electron release timestamp');
  return { shipped, latest, since, hours: Math.floor((now - Date.parse(since)) / 3_600_000) };
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  assert(response.ok, `${url} returned HTTP ${response.status}`);
  return response;
}

async function main() {
  const { values } = parseArgs({ options: { prepare: { type: 'boolean' }, critical: { type: 'boolean' }, watch: { type: 'boolean' } } });
  assert(!values.critical || values.prepare, 'Use --critical with --prepare');
  assert(!(values.watch && values.prepare), 'Choose either --watch or --prepare');
  const releases = await (await get('https://api.github.com/repos/SnowOpsHQ/frost/releases')).json();
  const newest = releases.filter((r) => !r.draft).sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
  assert.equal(newest?.tag_name, 'v' + version, 'Update the website version to the published release');
  const notes = JSON.parse(readFileSync(new URL('../apps/desktop/release-notes.json', import.meta.url))).releases;
  const note = notes.find((n) => n.version === version);
  assert(note, 'Missing desktop release notes');
  const sums = await (await get(downloadBase(version) + 'SHA256SUMS.txt')).text();
  const sumAsset = newest.assets.find((a) => a.name === 'SHA256SUMS.txt');
  assert.equal(sumAsset?.digest, 'sha256:' + createHash('sha256').update(sums).digest('hex'));
  const expected = buildManifest(note, newest, sums, values.critical);
  if (values.prepare) {
    console.log(JSON.stringify(expected, null, 2));
    return;
  }
  // Reuse the signer's TypeScript resolution hook and the desktop's actual verification code.
  await import('./sign-update-manifest.mjs');
  const { verifyEnvelope } = await import('../apps/desktop/src/main/update/manifest.ts');
  const url = new URL(updateFeedUrl(version));
  const bytes = readFileSync(new URL('../website/public' + url.pathname, import.meta.url));
  const result = verifyEnvelope(bytes, { now: Date.now() });
  assert(result.ok, `Invalid feed: ${result.reason}`);
  assert.equal(result.manifest.version, version);
  assert.deepEqual(result.manifest.artifacts, expected.artifacts);
  console.log(`Verified frost ${version} against GitHub assets and signed feed, expires ${result.manifest.expiresAt}`);
  if (!values.watch) return;
  assert(bytes.equals(Buffer.from(await (await get(url)).arrayBuffer())), 'Live feed differs from reviewed bytes');
  if (Date.parse(result.manifest.expiresAt) - Date.now() < 14 * DAY) {
    console.error('::error::Renew the signed update feed within 14 days.');
    process.exitCode = 1;
  }
  const lock = execFileSync('git', ['show', `refs/tags/v${version}:pnpm-lock.yaml`], { encoding: 'utf8' });
  const engines = [...lock.matchAll(/^  electron@(\d+\.\d+\.\d+):$/gm)];
  assert.equal(engines.length, 1, 'Expected a single shipped Electron version');
  const shipped = engines[0][1];
  const lag = engineLag(shipped, await (await get('https://registry.npmjs.org/electron')).json());
  console.log(`Shipped Electron ${shipped} with frost ${version}`);
  if (lag) {
    console.error(`::${lag.hours >= 24 ? 'error' : 'warning'}::Electron ${lag.latest} released ${lag.since} (${lag.hours}h ago). Triage now. Ship critical fixes in 24–48h. See docs/engine-maintenance.md.`);
    if (lag.hours >= 24) process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
