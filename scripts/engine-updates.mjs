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
import { updateChannelUrl } from '../specs/update-client.spec.ts';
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

// Anonymous API calls share one rate limit per address, which CI runners exhaust for each other.
export function apiHeaders(url, token) {
  return token && new URL(url).origin === 'https://api.github.com' ? { authorization: `Bearer ${token}` } : {};
}

async function get(url) {
  const response = await fetch(url, { headers: apiHeaders(url, process.env.GITHUB_TOKEN), signal: AbortSignal.timeout(30_000) });
  assert(response.ok, `${url} returned HTTP ${response.status}`);
  return response;
}

export function releaseTargets(releases, compare) {
  const published = releases.filter((r) => !r.draft && /^v/.test(r.tag_name) && VERSION_PATTERN.test(r.tag_name.slice(1)))
    .sort((a, b) => compare(b.tag_name.slice(1), a.tag_name.slice(1)));
  const stable = published.find((r) => !r.prerelease);
  return { preview: published[0], ...(stable && { stable }) };
}

async function prepare(release, critical) {
  const version = release.tag_name.slice(1);
  const notes = JSON.parse(readFileSync(new URL('../apps/desktop/release-notes.json', import.meta.url))).releases;
  const note = notes.find((n) => n.version === version);
  assert(note, 'Missing desktop release notes');
  const sums = await (await get(downloadBase(version) + 'SHA256SUMS.txt')).text();
  const sumAsset = release.assets.find((a) => a.name === 'SHA256SUMS.txt');
  assert.equal(sumAsset?.digest, 'sha256:' + createHash('sha256').update(sums).digest('hex'));
  return buildManifest(note, release, sums, critical);
}

async function verify(channel, expected, verifyEnvelope, watch) {
  const { version } = expected;
  const url = new URL(updateChannelUrl(channel));
  const bytes = readFileSync(new URL('../website/public' + url.pathname, import.meta.url));
  const result = verifyEnvelope(bytes, { now: Date.now() });
  assert(result.ok, `Invalid feed: ${result.reason}`);
  assert.equal(result.manifest.version, version);
  assert.deepEqual(result.manifest.artifacts, expected.artifacts);
  console.log(`Verified ${channel} feed for frost ${version} against GitHub assets, expires ${result.manifest.expiresAt}`);
  if (!watch) return;
  assert(bytes.equals(Buffer.from(await (await get(url)).arrayBuffer())), 'Live feed differs from reviewed bytes');
  if (Date.parse(result.manifest.expiresAt) - Date.now() < 14 * DAY) {
    console.error('::error::Renew the signed update feed within 14 days.');
    process.exitCode = 1;
  }
}

function checkEngine(version, registry) {
  const lock = execFileSync('git', ['show', `refs/tags/v${version}:pnpm-lock.yaml`], { encoding: 'utf8' });
  const engines = [...lock.matchAll(/^  electron@(\d+\.\d+\.\d+):$/gm)];
  assert.equal(engines.length, 1, 'Expected a single shipped Electron version');
  const shipped = engines[0][1];
  const lag = engineLag(shipped, registry);
  console.log(`Shipped Electron ${shipped} with frost ${version}`);
  if (lag) {
    console.error(`::${lag.hours >= 24 ? 'error' : 'warning'}::Electron ${lag.latest} released ${lag.since} (${lag.hours}h ago). Triage now. Ship critical fixes in 24–48h. See docs/engine-maintenance.md.`);
    if (lag.hours >= 24) process.exitCode = 1;
  }
}

// A broken feed must not hide another channel or the shipped engine's age.
async function check(label, run) {
  try {
    await run();
  } catch (error) {
    console.error(`::error::${label} — ${error.message}`);
    process.exitCode = 1;
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    prepare: { type: 'boolean' }, critical: { type: 'boolean' }, watch: { type: 'boolean' }, channel: { type: 'string' },
  } });
  assert(values.prepare || !(values.critical || values.channel), 'Use --critical and --channel only with --prepare');
  assert(!(values.watch && values.prepare), 'Choose either --watch or --prepare');
  // Reuse the signer's TypeScript resolution hook and the desktop's verification code.
  await import('./sign-update-manifest.mjs');
  const { compareVersions, verifyEnvelope } = await import('../apps/desktop/src/main/update/manifest.ts');
  const releases = [];
  for (let page = 1; ; page++) {
    const batch = await (await get(`https://api.github.com/repos${new URL(repository).pathname}/releases?per_page=100&page=${page}`)).json();
    releases.push(...batch);
    if (batch.length < 100) break;
  }
  const newest = releases.filter((r) => !r.draft).sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
  await check('Website', () => assert.equal(newest?.tag_name, 'v' + version, 'Update the website version to the published release'));
  const targets = releaseTargets(releases, compareVersions);
  if (values.prepare) {
    if (process.exitCode) return;
    const channel = values.channel ?? (newest.prerelease ? 'preview' : 'stable');
    assert(Object.hasOwn(targets, channel) && targets[channel], 'No published release for this channel');
    console.log(JSON.stringify(await prepare(targets[channel], values.critical), null, 2));
    return;
  }
  for (const [channel, release] of Object.entries(targets)) {
    await check(channel, async () => verify(channel, await prepare(release, false), verifyEnvelope, values.watch));
  }
  if (!values.watch) return;
  await check('Electron registry', async () => {
    const registry = await (await get('https://registry.npmjs.org/electron')).json();
    for (const release of new Set(Object.values(targets))) {
      await check(release.tag_name, () => checkEngine(release.tag_name.slice(1), registry));
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
