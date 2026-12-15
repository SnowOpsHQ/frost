// Spec: specs/ci-pipeline.spec.ts · Acceptance: specs/ci-pipeline.feature.md (release-draft-script)
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { CI_RELEASE_CHECKSUMS_FILE, isPrereleaseVersion, releaseVersionOfTag } from '@app/specs/ci-pipeline.spec';
import { LINUX_ARCHS, linuxArtifacts } from '@app/specs/linux-package.spec';
import { MAC_ARCHS, macArtifacts } from '@app/specs/macos-package.spec';
import { WIN_ARCHS, winArtifacts } from '@app/specs/windows-package.spec';

// @ts-expect-error — plain ESM script tested directly via Vitest.
import { expectedReleaseAssets, main } from '../../../../scripts/release-draft.mjs';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function createFixture(version: string, options: { readonly dropAsset?: string; readonly extraAsset?: string; readonly notesVersion?: string } = {}) {
  const root = makeTempDir('frost-release-draft-');
  const artifactsDir = path.join(root, 'artifacts');
  const stageDir = path.join(root, 'stage');
  const notesOut = path.join(root, 'release-notes.md');
  const outputFile = path.join(root, 'github-output.txt');
  const pkgFile = path.join(root, 'package.json');
  const notesJson = path.join(root, 'release-notes.json');

  writeFileSync(pkgFile, JSON.stringify({ version }), 'utf8');
  writeFileSync(
    notesJson,
    JSON.stringify({
      releases: [
        {
          version: options.notesVersion ?? version,
          date: '2026-12-11',
          title: 'Initial alpha release',
          items: ['First public alpha build for Linux, macOS and Windows.', { icon: 'theme', lead: 'Themes', text: 'follow your system.' }],
        },
      ],
    }),
    'utf8',
  );

  const relativePaths: string[] = [];
  for (const arch of LINUX_ARCHS) {
    const a = linuxArtifacts(version, arch);
    relativePaths.push(a.appImage, a.deb);
  }
  for (const arch of MAC_ARCHS) {
    const a = macArtifacts(version, arch);
    relativePaths.push(a.zip, a.dmg);
  }
  for (const arch of WIN_ARCHS) {
    const a = winArtifacts(version, arch);
    relativePaths.push(a.setupExe, a.zip, a.nupkg);
  }

  for (const rel of relativePaths) {
    if (options.dropAsset && path.posix.basename(rel) === options.dropAsset) continue;
    const dest = path.join(artifactsDir, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, `payload:${path.posix.basename(rel)}\n`, 'utf8');
  }
  if (options.extraAsset) {
    const extra = path.join(artifactsDir, options.extraAsset);
    mkdirSync(path.dirname(extra), { recursive: true });
    writeFileSync(extra, 'unexpected\n', 'utf8');
  }

  return { root, artifactsDir, stageDir, notesOut, outputFile, pkgFile, notesJson };
}

describe('release-draft-script', () => {
  test('tag and prerelease helpers', () => {
    expect(releaseVersionOfTag('v0.1.0-alpha.1')).toBe('0.1.0-alpha.1');
    expect(releaseVersionOfTag('v0.1.0')).toBe('0.1.0');
    expect(releaseVersionOfTag('0.1.0')).toBeNull();
    expect(releaseVersionOfTag('vnot-a-version')).toBeNull();
    expect(isPrereleaseVersion('0.1.0-alpha.1')).toBe(true);
    expect(isPrereleaseVersion('0.1.0')).toBe(false);
    expect(isPrereleaseVersion('0.1.0+build.1')).toBe(false);
  });

  test('stages expected verified assets, writes SHA256SUMS and release notes', () => {
    const version = '0.1.0-alpha.1';
    const fixture = createFixture(version);
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = main(['--artifacts', fixture.artifactsDir, '--stage', fixture.stageDir, '--notes', fixture.notesOut, '--package-json', fixture.pkgFile, '--release-notes', fixture.notesJson], {
      env: { GITHUB_REF_NAME: `v${version}`, GITHUB_OUTPUT: fixture.outputFile },
      stdout: (line: string) => stdout.push(line),
      stderr: (line: string) => stderr.push(line),
    });

    expect(stderr).toEqual([]);
    expect(code).toBe(0);

    const expected = expectedReleaseAssets(version);
    expect(expected).toEqual([
      'frost-0.1.0-alpha.1-arm64.dmg',
      'frost-0.1.0-alpha.1-x64-setup.exe',
      'frost-0.1.0-alpha.1-x64.AppImage',
      'frost-0.1.0-alpha1-full.nupkg',
      'frost-darwin-arm64-0.1.0-alpha.1.zip',
      'frost-win32-x64-0.1.0-alpha.1.zip',
      'frost_0.1.0~alpha.1_amd64.deb',
    ]);
    const deb = 'frost_0.1.0.alpha.1_amd64.deb';
    const staged = expected.map((file: string) => file.endsWith('.deb') ? deb : file);
    expect(readdirSync(fixture.stageDir).sort()).toEqual([...staged, CI_RELEASE_CHECKSUMS_FILE].sort());
    expect(readFileSync(path.join(fixture.stageDir, deb), 'utf8')).toBe('payload:frost_0.1.0~alpha.1_amd64.deb\n');

    const notes = readFileSync(fixture.notesOut, 'utf8');
    const checksums = readFileSync(path.join(fixture.stageDir, CI_RELEASE_CHECKSUMS_FILE), 'utf8').trim().split('\n');
    expect(checksums).toHaveLength(staged.length);
    for (const file of staged) {
      const digest = createHash('sha256').update(readFileSync(path.join(fixture.stageDir, file))).digest('hex');
      expect(checksums).toContain(`${digest}  ${file}`);
      expect(notes).toContain(`${digest}  ${file}`);
    }

    expect(notes).toContain('## Initial alpha release');
    expect(notes).toContain('- First public alpha build for Linux, macOS and Windows.');
    expect(notes).toContain('- Themes follow your system.');
    expect(notes).toContain('SHA256SUMS.txt');
    expect(notes).toContain('signed with Developer ID and notarized by Apple');
    expect(notes).toContain('Windows and Linux builds are unsigned');
    expect(notes).toContain('Help → About frost');
    expect(notes).toContain('`-setup.exe`');
    expect(notes).toContain('`.nupkg`');

    const outputs = readFileSync(fixture.outputFile, 'utf8');
    expect(outputs).toContain('tag=v0.1.0-alpha.1\n');
    expect(outputs).toContain('version=0.1.0-alpha.1\n');
    expect(outputs).toContain('title=frost v0.1.0-alpha.1\n');
    expect(outputs).toContain('prerelease=true\n');
  });

  test('refuses tag mismatch, missing release note, missing asset or stray asset', () => {
    const version = '0.1.0-alpha.1';

    // Tag mismatch
    {
      const fixture = createFixture(version);
      const stderr: string[] = [];
      const code = main(['--artifacts', fixture.artifactsDir, '--stage', fixture.stageDir, '--notes', fixture.notesOut, '--package-json', fixture.pkgFile, '--release-notes', fixture.notesJson], {
        env: { GITHUB_REF_NAME: 'v0.2.0' },
        stderr: (line: string) => stderr.push(line),
      });
      expect(code).toBe(1);
      expect(stderr.join('\n')).toMatch(/does not match/);
    }

    // Missing release notes entry
    {
      const fixture = createFixture(version, { notesVersion: '0.0.0' });
      const stderr: string[] = [];
      const code = main(['--artifacts', fixture.artifactsDir, '--stage', fixture.stageDir, '--notes', fixture.notesOut, '--package-json', fixture.pkgFile, '--release-notes', fixture.notesJson], {
        env: { GITHUB_REF_NAME: `v${version}` },
        stderr: (line: string) => stderr.push(line),
      });
      expect(code).toBe(1);
      expect(stderr.join('\n')).toMatch(/no release-notes entry/i);
    }

    // Missing expected artifact
    {
      const fixture = createFixture(version, { dropAsset: 'frost_0.1.0~alpha.1_amd64.deb' });
      const stderr: string[] = [];
      const code = main(['--artifacts', fixture.artifactsDir, '--stage', fixture.stageDir, '--notes', fixture.notesOut, '--package-json', fixture.pkgFile, '--release-notes', fixture.notesJson], {
        env: { GITHUB_REF_NAME: `v${version}` },
        stderr: (line: string) => stderr.push(line),
      });
      expect(code).toBe(1);
      expect(stderr.join('\n')).toMatch(/missing.*frost_0\.1\.0~alpha\.1_amd64\.deb/i);
    }

    // Unexpected stray file
    {
      const fixture = createFixture(version, { extraAsset: 'stray/evil.exe' });
      const stderr: string[] = [];
      const code = main(['--artifacts', fixture.artifactsDir, '--stage', fixture.stageDir, '--notes', fixture.notesOut, '--package-json', fixture.pkgFile, '--release-notes', fixture.notesJson], {
        env: { GITHUB_REF_NAME: `v${version}` },
        stderr: (line: string) => stderr.push(line),
      });
      expect(code).toBe(1);
      expect(stderr.join('\n')).toMatch(/unexpected.*evil\.exe/i);
    }
  });
});
