// Acceptance: specs/engine-updates.feature.md (engine-dependency)
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CI_PLATFORMS, CI_RUNNERS, planCi } from '@app/specs/ci-pipeline.spec';

const read = (name: string) => readFileSync(new URL('../../../../' + name, import.meta.url), 'utf8');

test('engine-dependency', () => {
  const files = ['apps/desktop/package.json', 'packages/ipc-contract/package.json'];
  const pins = files.map((file) => JSON.parse(read(file)).devDependencies.electron);
  expect(pins[0]).toMatch(/^\d+\.\d+\.\d+$/);
  expect(pins[1]).toBe(pins[0]);
  expect(read('pnpm-lock.yaml').match(/^  electron@[\d.]+:$/gm)).toEqual([`  electron@${pins[0]}:`]);
  const monitor = read('.github/dependabot.yml');
  expect(monitor).toContain('dependency-name: "electron"');
  expect(monitor).toMatch(/cronjob: "\d+ \d+ \* \* \*"/);
  for (const file of [...files, 'pnpm-lock.yaml']) {
    const plan = planCi({ event: 'pull_request', changed: [file] });
    expect(plan.platforms).toBe(true);
    for (const platform of CI_PLATFORMS) {
      expect(plan.unit.some((job) => job.os === CI_RUNNERS[platform])).toBe(true);
      expect(plan.e2e.some((job) => job.os === CI_RUNNERS[platform] && job.gating)).toBe(true);
    }
  }
});
