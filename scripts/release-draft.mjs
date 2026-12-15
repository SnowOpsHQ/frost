#!/usr/bin/env node
// Prepares the assets, checksums and release notes for a draft GitHub Release
// (specs/ci-pipeline.spec.ts; acceptance: specs/ci-pipeline.feature.md, `release-draft-script`),
// run by the `release` job of `.github/workflows/ci.yml`:
//
//   node scripts/release-draft.mjs --artifacts release-artifacts --stage release-stage --notes release-notes.md
//
// The specs are plain erasable TypeScript with no external imports, loaded with Node's built-in
// type stripping (Node >= 22.18).
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const { CI_RELEASE_CHECKSUMS_FILE, formatReleaseNotes, isPrereleaseVersion, releaseVersionOfTag } = await import('../specs/ci-pipeline.spec.ts');
const { LINUX_ARCHS, linuxArtifacts } = await import('../specs/linux-package.spec.ts');
const { MAC_ARCHS, macArtifacts } = await import('../specs/macos-package.spec.ts');
const { WIN_ARCHS, winArtifacts } = await import('../specs/windows-package.spec.ts');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PACKAGE_JSON = path.join(ROOT, 'apps/desktop/package.json');
const DEFAULT_RELEASE_NOTES = path.join(ROOT, 'apps/desktop/release-notes.json');

/** Sorted basenames of every verified platform artifact expected for `version`. */
export function expectedReleaseAssets(version) {
  const files = [];
  for (const arch of LINUX_ARCHS) {
    const a = linuxArtifacts(version, arch);
    files.push(path.posix.basename(a.appImage), path.posix.basename(a.deb));
  }
  for (const arch of MAC_ARCHS) {
    const a = macArtifacts(version, arch);
    files.push(path.posix.basename(a.zip), path.posix.basename(a.dmg));
  }
  for (const arch of WIN_ARCHS) {
    const a = winArtifacts(version, arch);
    files.push(path.posix.basename(a.setupExe), path.posix.basename(a.zip), path.posix.basename(a.nupkg));
  }
  return files.sort();
}

/** Recursively lists regular files under `dir`. */
function collectFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectFiles(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

/**
 * @param {readonly string[]} argv
 * @param {{
 *   env: Readonly<Record<string, string | undefined>>,
 *   stdout?: (line: string) => void,
 *   stderr?: (line: string) => void,
 * }} options
 * @returns {number}
 */
export function main(argv, options = { env: process.env }) {
  const env = options.env;
  const stdout = options.stdout ?? ((line) => console.log(line));
  const stderr = options.stderr ?? ((line) => console.error(line));

  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        artifacts: { type: 'string' },
        stage: { type: 'string' },
        notes: { type: 'string' },
        'package-json': { type: 'string', default: DEFAULT_PACKAGE_JSON },
        'release-notes': { type: 'string', default: DEFAULT_RELEASE_NOTES },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    stderr(`release-draft: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }

  if (!values.artifacts || !values.stage || !values.notes) {
    stderr('usage: node scripts/release-draft.mjs --artifacts <dir> --stage <dir> --notes <file>');
    return 2;
  }

  const tag = env['GITHUB_REF_NAME'] ?? '';
  const tagVersion = releaseVersionOfTag(tag);
  if (tagVersion === null) {
    stderr(`release-draft: GITHUB_REF_NAME is not a valid v<version> tag (${JSON.stringify(tag)})`);
    return 1;
  }

  const pkg = JSON.parse(readFileSync(values['package-json'], 'utf8'));
  if (typeof pkg.version !== 'string' || pkg.version !== tagVersion) {
    stderr(`release-draft: tag ${tag} (${tagVersion}) does not match package.json version (${JSON.stringify(pkg.version)})`);
    return 1;
  }

  const releaseNotes = JSON.parse(readFileSync(values['release-notes'], 'utf8'));
  const entry = Array.isArray(releaseNotes.releases) ? releaseNotes.releases.find((item) => item?.version === tagVersion) : undefined;
  if (!entry || typeof entry.title !== 'string' || !Array.isArray(entry.items) || entry.items.length === 0) {
    stderr(`release-draft: no release-notes entry found for version ${tagVersion}`);
    return 1;
  }

  const expected = expectedReleaseAssets(tagVersion);
  const expectedSet = new Set(expected);
  const byName = new Map();
  for (const file of collectFiles(values.artifacts)) {
    const base = path.basename(file);
    if (byName.has(base)) {
      stderr(`release-draft: duplicate artifact file ${base}`);
      return 1;
    }
    if (!expectedSet.has(base)) {
      stderr(`release-draft: unexpected artifact file ${base}`);
      return 1;
    }
    if (statSync(file).size === 0) {
      stderr(`release-draft: empty artifact file ${base}`);
      return 1;
    }
    byName.set(base, file);
  }

  const missing = expected.filter((name) => !byName.has(name));
  if (missing.length > 0) {
    stderr(`release-draft: missing expected artifact(s): ${missing.join(', ')}`);
    return 1;
  }

  rmSync(values.stage, { recursive: true, force: true });
  mkdirSync(values.stage, { recursive: true });

  const checksums = [];
  for (const name of expected) {
    const src = byName.get(name);
    // GitHub replaces the Debian prerelease separator on upload. Hash and list the download name.
    const file = name.replaceAll('~', '.');
    const dest = path.join(values.stage, file);
    copyFileSync(src, dest);
    const sha256 = createHash('sha256').update(readFileSync(dest)).digest('hex');
    checksums.push({ file, sha256 });
  }

  const checksumsBody = `${checksums.map((c) => `${c.sha256}  ${c.file}`).join('\n')}\n`;
  writeFileSync(path.join(values.stage, CI_RELEASE_CHECKSUMS_FILE), checksumsBody, 'utf8');

  const markdown = formatReleaseNotes({ version: tagVersion, title: entry.title, items: entry.items, checksums });
  mkdirSync(path.dirname(path.resolve(values.notes)), { recursive: true });
  writeFileSync(values.notes, markdown, 'utf8');

  const prerelease = isPrereleaseVersion(tagVersion);
  const title = `frost ${tag}`;
  const outputs = [`tag=${tag}`, `version=${tagVersion}`, `title=${title}`, `prerelease=${prerelease}`];
  for (const line of outputs) stdout(line);
  if (env['GITHUB_OUTPUT']) appendFileSync(env['GITHUB_OUTPUT'], `${outputs.join('\n')}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2), { env: process.env }));
}
