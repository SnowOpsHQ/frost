// specs/macos-package.feature.md — signing-keychain-cleanup. No real Keychain or network access.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { CI_MAC_SIGN_SECRETS } from '@app/specs/ci-pipeline.spec';

const script = fileURLToPath(new URL('../../scripts/ci-sign-mac.sh', import.meta.url));
test.skipIf(process.platform === 'win32').each(['success', 'import', 'notary', 'build', 'missing'])(
  'signing-keychain-cleanup (%s)', (scenario) => {
    const root = mkdtempSync(path.join(tmpdir(), 'mac ci '));
    const stub = (name: string, code: string) => writeFileSync(path.join(root, name), '#!/bin/bash\nset -eu\n' + code, { mode: 0o700 });
    try {
      stub('security', `
echo "$1" >> "$RUNNER_TEMP/log"
case "$1" in
  list-keychains)
    if [ "$#" = 3 ]; then echo '    "/old path/login.keychain-db"'
    elif [ "$4" = -s ] && [ "$5" = "/old path/login.keychain-db" ]; then echo restored >> "$RUNNER_TEMP/log"; fi ;;
  create-keychain) touch "$4" ;;
  import) test "$SCENARIO" != import ;;
  find-identity) echo "1) AABBCC \\"$APPLE_SIGNING_IDENTITY\\"" ;;
esac`);
      stub('xcrun', `
test "$1 $2" = "notarytool store-credentials"
test "$SCENARIO" != notary`);
      stub('pnpm', `
test "$1" = make:mac
test "$FROST_MAC_BUILD" = release
test -f "$APPLE_NOTARY_KEYCHAIN"
test -n "$APPLE_NOTARY_PROFILE"
if env | grep -Eq '^(MAC_CERTIFICATE_|APPLE_ID=|APPLE_APP_SPECIFIC_PASSWORD=)'; then exit 41; fi
echo make >> "$RUNNER_TEMP/log"
test "$SCENARIO" != build`);
      const result = spawnSync('bash', [script], {
        env: {
          PATH: root + ':/usr/bin:/bin', SCENARIO: scenario, RUNNER_TEMP: root,
          ...Object.fromEntries(CI_MAC_SIGN_SECRETS.map((name) => [name, 'sentinel-value'])),
          APPLE_SIGNING_IDENTITY: 'Developer ID Application: Test (TEAM123456)', APPLE_TEAM_ID: 'TEAM123456',
          MAC_CERTIFICATE_P12_BASE64: scenario === 'missing' ? '' : 'dGVzdA==',
        },
        encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(scenario === 'success' ? 0 : 1);
      expect(result.stdout + result.stderr).not.toContain('sentinel-value');
      expect(readdirSync(root).sort()).toEqual(scenario === 'missing' ? ['pnpm', 'security', 'xcrun'] : ['log', 'pnpm', 'security', 'xcrun']);
      if (scenario === 'missing') return;
      const log = readFileSync(path.join(root, 'log'), 'utf8');
      expect(log).toContain('delete-keychain');
      expect(log).toContain('restored');
      expect(log.includes('make')).toBe(['success', 'build'].includes(scenario));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
