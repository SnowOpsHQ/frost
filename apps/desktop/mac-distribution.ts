// Release checks for specs/macos-package.feature.md. The caller throws on every tool failure.
import { MAC_DEVELOPER_ID } from '../../specs/macos-package.spec.ts';

export function verifyMacDistribution(
  file: string,
  identity: string,
  run: (command: string, args: string[]) => string,
): void {
  const team = MAC_DEVELOPER_ID.exec(identity)?.[1];
  if (!team) throw new Error('Set APPLE_SIGNING_IDENTITY to the expected Developer ID Application certificate name');
  const image = file.endsWith('.dmg');
  const details = run('codesign', ['--display', '--verbose=4', file]);
  if (/^Authority=(.+)$/m.exec(details)?.[1] !== identity || /^TeamIdentifier=(.+)$/m.exec(details)?.[1] !== team) {
    throw new Error(`Unexpected signing identity or team for ${file}`);
  }
  if (!/^Timestamp=.+$/m.test(details)) throw new Error(`Missing secure timestamp on ${file}`);
  if (!image && !/^CodeDirectory .*flags=\S*\(.*\bruntime\b.*\)/m.test(details)) {
    throw new Error(`Missing hardened runtime on ${file}`);
  }
  run('xcrun', ['stapler', 'validate', file]);
  const assessment = image ? ['open', '--context', 'context:primary-signature'] : ['execute'];
  run('spctl', ['--assess', '--type', ...assessment, '--verbose=4', file]);
}
