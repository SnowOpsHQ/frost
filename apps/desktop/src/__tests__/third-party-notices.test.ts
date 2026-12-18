// Spec: specs/seo-speed.feature.md (Licenses) · the injected libraries are used unmodified (Global Constraints)
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import webVitalsSource from 'virtual:web-vitals-iife';
import { AXE_SCRIPT } from '../main/seo/axe-script';
import { vitalsScript } from '../main/seo/vitals';
import { buildThirdPartyNotices, NOTICE_PACKAGES, NOTICES_FILE, packageDir, tarballUrl, VENDORED_SOURCES } from '../../third-party-notices';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const committed = () => readFileSync(path.join(APP, NOTICES_FILE), 'utf8');
const installed = (name: string, file: string) => readFileSync(path.join(packageDir(name, 'apps/desktop'), file), 'utf8');

describe('third-party notices', () => {
  test('notices-file-is-current', () => {
    // Regenerate with `pnpm --filter @app/desktop notices` when a dependency changes.
    expect(committed()).toBe(buildThirdPartyNotices());
  });

  test('notices-cover-the-injected-libraries', () => {
    const text = committed();
    // web-vitals: Apache-2.0, its full license text.
    const vitals = installed('web-vitals', 'LICENSE').trimEnd();
    expect(vitals).toContain('END OF TERMS AND CONDITIONS');
    expect(text).toContain(vitals);
    expect(text).toMatch(/web-vitals \d+\.\d+\.\d+\n=+\nLicense: Apache-2\.0/);
    // axe-core: MPL-2.0, its notice, where its source is, its license and third-party notices.
    const axeVersion = (JSON.parse(installed('axe-core', 'package.json')) as { version: string }).version;
    expect(text).toContain('axe-core is subject to the terms of the Mozilla Public License, v. 2.0');
    expect(text).toContain(`Package source: ${tarballUrl('axe-core', axeVersion)}`);
    expect(text).toContain('Repository: https://github.com/dequelabs/axe-core');
    expect(text).toContain(installed('axe-core', 'LICENSE').trimEnd());
    expect(text).toContain(installed('axe-core', 'LICENSE-3RD-PARTY.txt').replace(/\r\n/g, '\n').trimEnd());
    // The other bundled runtime packages too.
    for (const pkg of NOTICE_PACKAGES) expect(text, pkg.name).toMatch(new RegExp(`\\n${pkg.name.replace('/', '\\/')} \\d`));
    expect(tarballUrl('@trpc/client', '11.19.0')).toBe('https://registry.npmjs.org/@trpc/client/-/client-11.19.0.tgz');
  });

  test('notices-cover-the-intent-runtime', () => {
    // specs/intent-classifier.feature.md (Packaging): onnxruntime-node and onnxruntime-common ship in
    // the package (the native library too) with no license file of their own, so the notices carry
    // ONNX Runtime's MIT license and the native library's own third-party notices, from upstream.
    const text = committed();
    for (const name of ['onnxruntime-node', 'onnxruntime-common']) {
      expect(readdirSync(packageDir(name, name === 'onnxruntime-node' ? 'apps/desktop' : 'node_modules/onnxruntime-node')).filter((file) => /^licen[cs]e/i.test(file))).toEqual([]);
      expect(text).toMatch(new RegExp(`\\n${name} \\d+\\.\\d+\\.\\d+\\n=+\\nLicense: MIT`));
    }
    expect(text).toContain('MIT License\n\nCopyright (c) Microsoft Corporation');
    const notices = readFileSync(path.join(APP, 'licenses/onnxruntime-1.31.1-ThirdPartyNotices.txt'), 'utf8');
    expect(notices.startsWith('THIRD PARTY SOFTWARE NOTICES AND INFORMATION')).toBe(true);
    expect(text).toContain(notices.trimEnd());
  });

  test('notices-cover-the-vendored-components', () => {
    // specs/agent-surfaces.feature.md: the agent's result cards are AI Elements and shadcn/ui
    // component sources, copied into the repository. The notices name each source, its commit, its
    // files and its license, with the upstream license file's text.
    const text = committed();
    expect(VENDORED_SOURCES.map((source) => source.name)).toEqual(['AI Elements', 'shadcn/ui']);
    for (const source of VENDORED_SOURCES) {
      expect(source.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(text).toContain(`\n${source.name} (source files copied into frost)\n`);
      expect(text).toContain(`Source: ${source.repository}/tree/${source.commit}/${source.path}`);
      expect(text).toContain(source.licenseText.trimEnd());
      for (const file of source.files) expect(text).toContain(`${source.directory}/${file}`);
    }
    // The list and the folders agree: every copied file is listed, and each one's header names the
    // upstream repository and the commit the notices name.
    for (const source of VENDORED_SOURCES) {
      const directory = path.join(APP, '../..', source.directory);
      expect(readdirSync(directory).sort(), source.directory).toEqual([...source.files].sort());
      for (const file of source.files) {
        const header = readFileSync(path.join(directory, file), 'utf8').split('\n').slice(0, 4).join('\n');
        expect(header, file).toContain(source.repository.replace('https://', ''));
        expect(header, file).toContain(`${source.paths?.[file] ?? source.path}/${file}`);
        expect(header, file).toContain(source.commit);
      }
    }
    expect(text).toContain('Copyright 2023 Vercel, Inc.');
    expect(text).toContain('Copyright (c) 2023 shadcn');
    // The helpers the copies import are bundled, so they are listed as packages.
    for (const name of ['class-variance-authority', 'clsx', 'tailwind-merge', 'tailwindcss']) expect(NOTICE_PACKAGES.some((pkg) => pkg.name === name), name).toBe(true);
  });

  test('injected-libraries-are-unmodified', () => {
    // axe-core: the script starts with the exact bytes of the published axe.min.js.
    const axe = readFileSync(path.join(packageDir('axe-core', 'apps/desktop'), 'axe.min.js'), 'utf8');
    expect(AXE_SCRIPT.startsWith(axe)).toBe(true);
    expect(AXE_SCRIPT.slice(axe.length)).toBe('\n;void 0;');
    // web-vitals: the published IIFE, only its source-map comment dropped.
    const iife = readFileSync(path.join(packageDir('web-vitals', 'apps/desktop'), 'dist/web-vitals.iife.js'), 'utf8');
    expect(webVitalsSource).toBe(iife.replace(/\n\/\/# sourceMappingURL=\S*\s*$/, '\n'));
    expect(vitalsScript()).toContain(webVitalsSource);
  });
});
