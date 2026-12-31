#!/usr/bin/env node
// The CI pipeline's plan and verdict (specs/ci-pipeline.spec.ts; acceptance:
// specs/ci-pipeline.feature.md), run by .github/workflows/ci.yml:
//
//   git diff --no-renames --name-only -z HEAD^1 HEAD | node scripts/ci-plan.mjs plan  (PR preflight)
//   node scripts/ci-plan.mjs verdict                                     (job `ci-passed`)
//
// `plan` reads GITHUB_EVENT_NAME and GITHUB_REF, changed files on stdin for PRs and main pushes,
// the scope a run on demand asked for from CI_SCOPE (empty: the default) and who runs macOS's jobs
// from CI_MACOS_HOST (empty: the default). It
// appends `platforms`, `macos`, `macos-runner`, `unit` and `e2e` to the file named by GITHUB_OUTPUT
// (the two matrices as `{"include":[…]}`), a table of the planned jobs to the file named by
// GITHUB_STEP_SUMMARY, and prints the plan.
//
// `verdict` reads NEEDS (the workflow's `toJSON(needs)`) and PLATFORMS (the plan's answer), prints
// every job's result and exits 1 with the problems unless the run passed.
//
// The spec is erasable TypeScript with no imports, loaded with Node's built-in type stripping
// (Node >= 22.18).
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { CI_DEFAULT_MACOS_HOST, CI_DEFAULT_SCOPE, CI_DISPATCH_EVENT, CI_MACOS_HOST_ENV, CI_MACOS_HOSTS, CI_PULL_REQUEST_EVENT, CI_SCOPE_ENV, CI_SCOPES, ciVerdict, isCiMacosHost, isCiScope, isMainPush, planCi } = await import('../specs/ci-pipeline.spec.ts');

const USAGE = 'usage: node scripts/ci-plan.mjs plan|verdict';

/** A GitHub Actions event name: lowercase words joined by underscores. */
const EVENT_PATTERN = /^[a-z][a-z_]*$/;

/**
 * @param {readonly string[]} argv
 * @param {{
 *   env: Readonly<Record<string, string | undefined>>,
 *   stdin?: () => string,
 *   stdout?: (line: string) => void,
 *   stderr?: (line: string) => void,
 *   append?: (file: string, text: string) => void,
 * }} options
 * @returns {number} the exit code
 */
export function main(argv, options) {
  const env = options.env;
  const stdout = options.stdout ?? ((line) => console.log(line));
  const stderr = options.stderr ?? ((line) => console.error(line));
  const append = options.append ?? ((file, text) => appendFileSync(file, text));
  const [command, ...rest] = argv;
  if (rest.length > 0 || (command !== 'plan' && command !== 'verdict')) {
    stderr(USAGE);
    return 2;
  }

  if (command === 'plan') {
    const event = env['GITHUB_EVENT_NAME'] ?? '';
    if (!EVENT_PATTERN.test(event)) {
      stderr(`ci-plan: GITHUB_EVENT_NAME is not an event name (${JSON.stringify(event)})`);
      return 1;
    }
    // Empty for every event but a run on demand, and for one started before the input existed.
    const scope = env[CI_SCOPE_ENV] || CI_DEFAULT_SCOPE;
    if (!isCiScope(scope)) {
      stderr(`ci-plan: ${CI_SCOPE_ENV} is not one of ${CI_SCOPES.join(', ')} (${JSON.stringify(scope)})`);
      return 1;
    }
    // Empty unless the repository variable of that name is set.
    const macosHost = env[CI_MACOS_HOST_ENV] || CI_DEFAULT_MACOS_HOST;
    if (!isCiMacosHost(macosHost)) {
      stderr(`ci-plan: ${CI_MACOS_HOST_ENV} is not one of ${Object.keys(CI_MACOS_HOSTS).join(', ')} (${JSON.stringify(macosHost)})`);
      return 1;
    }
    const ref = env['GITHUB_REF'];
    const readChanges = event === CI_PULL_REQUEST_EVENT || isMainPush(event, ref);
    const changed = readChanges ? paths((options.stdin ?? (() => readFileSync(0, 'utf8')))()) : [];
    const plan = planCi({ event, ref, changed, scope, macosHost });
    const outputs = [`platforms=${plan.platforms}`, `macos=${plan.macos}`, `macos-runner=${plan.macosRunner}`, `unit=${JSON.stringify({ include: plan.unit })}`, `e2e=${JSON.stringify({ include: plan.e2e })}`];
    for (const line of outputs) stdout(line);
    if (env['GITHUB_OUTPUT']) append(env['GITHUB_OUTPUT'], `${outputs.join('\n')}\n`);
    if (env['GITHUB_STEP_SUMMARY']) append(env['GITHUB_STEP_SUMMARY'], summary(event, changed, plan));
    return 0;
  }

  let needs;
  try {
    needs = JSON.parse(env['NEEDS'] ?? '');
  } catch {
    needs = null;
  }
  if (needs === null || typeof needs !== 'object' || Array.isArray(needs)) {
    stderr('ci-plan: NEEDS is not the JSON object of the jobs this one needs');
    return 1;
  }
  for (const [job, value] of Object.entries(needs)) stdout(`${job}: ${typeof value?.result === 'string' ? value.result : 'missing'}`);
  const verdict = ciVerdict({ needs, platforms: env['PLATFORMS'] ?? '', macos: env['MACOS'] ?? '' });
  if (verdict.ok) {
    stdout('CI passed.');
    return 0;
  }
  for (const problem of verdict.problems) stderr(`ci-plan: ${problem}`);
  return 1;
}

/** @param {string} text */
function paths(text) {
  // Git uses -z to preserve unusual filenames. Also accept line-oriented input for local use.
  return text.split(text.includes('\0') ? '\0' : /\r?\n/).filter((file) => file !== '');
}

/**
 * The plan as a Markdown table for the run's summary page.
 * @param {string} event
 * @param {readonly string[]} changed
 * @param {ReturnType<typeof planCi>} plan
 */
function summary(event, changed, plan) {
  const why =
    event !== CI_PULL_REQUEST_EVENT && changed.length === 0
      ? plan.platforms
        ? `a \`${event}\` run covers every platform`
        : `this \`${CI_DISPATCH_EVENT}\` run asked for the Linux jobs only`
      : plan.platforms
        ? `${changed.length} changed file(s), at least one outside the Linux-only paths`
        : `${changed.length} changed file(s), all in the Linux-only paths`;
  const rows = [
    '### CI plan',
    '',
    `Windows and the Linux and Windows package jobs: **${plan.platforms ? 'run' : 'skipped'}** (${why}).`,
    '',
    `macOS's jobs: **${plan.macos ? 'run' : 'skipped'}**${plan.platforms && !plan.macos ? ' (a pull request leaves them to `main`; `gh workflow run ci.yml --ref <branch>` runs them for a branch)' : ''}.`,
    '',
    '| Job | Runner | Shard | Fails the run |',
    '| --- | --- | --- | --- |',
    ...plan.unit.map((job) => `| Unit · ${job.name} | ${job.os} | ${job.shard || '—'} | yes |`),
    ...plan.e2e.map((job) => `| E2E · ${job.name} | ${job.os} | ${job.shard} | ${job.gating ? 'yes' : 'no'} |`),
  ];
  return `${rows.join('\n')}\n`;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), { env: process.env });
}
