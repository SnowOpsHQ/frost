// Spec: specs/ci-pipeline.spec.ts · Acceptance: specs/ci-pipeline.feature.md (The plan, The verdict, The command line)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  CI_ALWAYS_JOBS,
  CI_DEFAULT_MACOS_HOST,
  CI_DEFAULT_SCOPE,
  CI_DISPATCH_EVENT,
  CI_E2E_GATING,
  CI_MACOS_HOST_ENV,
  CI_MACOS_HOSTS,
  CI_MACOS_JOBS,
  CI_ON_PULL_REQUESTS,
  CI_AFTER_UNIT_JOBS,
  CI_E2E_SHARDS,
  CI_LINUX_VERDICT_NAME,
  CI_VERDICT_NAME,
  CI_MACOS_AT_ONCE,
  CI_RETRY_MAX_ATTEMPTS,
  ciRetry,
  ciRunSuperseded,
  CI_PLATFORM_JOBS,
  CI_PLATFORM_LABELS,
  CI_PLATFORMS,
  CI_RUNNERS,
  CI_SCOPE_ENV,
  CI_SCOPES,
  CI_UNIT_DESKTOP_SHARDS,
  ciVerdict,
  isCiMacosHost,
  isCiScope,
  isLinuxOnlyPath,
  planCi,
  type CiPlatform,
} from '@app/specs/ci-pipeline.spec';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const SCRIPT = path.join(ROOT, 'scripts/ci-plan.mjs');

/** The script's exports (it is plain JavaScript; this is the part the tests use). */
interface PlanModule {
  main(
    argv: readonly string[],
    options: {
      env: Readonly<Record<string, string | undefined>>;
      stdin?: () => string;
      stdout?: (line: string) => void;
      stderr?: (line: string) => void;
      append?: (file: string, text: string) => void;
    },
  ): number;
}
const cli = (await import(pathToFileURL(SCRIPT).href)) as PlanModule;

const full = planCi({ event: 'push', changed: [] });
/** The runner of each platform's unit and e2e jobs: GitHub's, but macOS's on the default host. */
const RUNNERS: Readonly<Record<CiPlatform, string>> = { ...CI_RUNNERS, macos: CI_MACOS_HOSTS[CI_DEFAULT_MACOS_HOST] };
const platformOf = (os: string): CiPlatform => {
  const platform = CI_PLATFORMS.find((candidate) => RUNNERS[candidate] === os);
  if (!platform) throw new Error(`no platform runs on ${os}`);
  return platform;
};
/** A pull request's plan with platforms on: the full one without the jobs of the platforms it leaves to main (`CI_ON_PULL_REQUESTS`). */
const fullPullRequest = {
  platforms: true,
  macos: false,
  macosRunner: full.macosRunner,
  unit: full.unit.filter((job) => CI_ON_PULL_REQUESTS[platformOf(job.os)]),
  e2e: full.e2e.filter((job) => CI_ON_PULL_REQUESTS[platformOf(job.os)]),
};
const shards = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1}/${n}`);

describe('planCi', () => {
  test('plan-defaults-to-every-platform', () => {
    for (const event of ['push', 'workflow_dispatch', 'schedule', 'merge_group', '']) {
      for (const changed of [[], ['docs/a.md'], ['apps/desktop/src/main/index.ts']]) {
        const plan = planCi({ event, changed });
        expect(plan, event).toEqual(full);
        expect(plan.platforms, event).toBe(true);
        for (const platform of CI_PLATFORMS) {
          expect(plan.unit.some((job) => job.os === RUNNERS[platform]), platform).toBe(true);
          expect(plan.e2e.some((job) => job.os === RUNNERS[platform]), platform).toBe(true);
        }
        // The default scope, named or not, changes nothing.
        expect(planCi({ event, changed, scope: CI_DEFAULT_SCOPE }), event).toEqual(full);
      }
    }
  });

  test('website-and-documentation-only', () => {
    const main = { event: 'push', ref: 'refs/heads/main' };
    const site = ['website/src/lib/release.ts', 'website/package-lock.json'];
    const docs = ['docs/ui-reference/shot.png', 'AGENTS.md', 'apps/desktop/README.md', 'specs/website.feature.md', 'packages/db/README.MD'];
    const linux = planCi({ event: 'pull_request', changed: ['docs/a.md'] });
    for (const trigger of [{ event: 'pull_request' }, main]) {
      for (const changed of [site, docs, [...site, ...docs]]) {
        expect(planCi({ ...trigger, changed })).toEqual(linux);
        for (const file of ['apps/desktop/src/main/index.ts', 'specs/website.spec.ts', '.github/workflows/ci.yml', 'website-old/a.js']) {
          expect(planCi({ ...trigger, changed: [...changed, file] }), file).toEqual(trigger === main ? full : fullPullRequest);
        }
      }
    }
    for (const changed of [[], ['security/baseline.json'], ['semgrep/rule.yml']]) {
      expect(planCi({ ...main, changed })).toEqual(full);
    }
    for (const ref of ['refs/tags/v0.1.0-alpha.3', 'refs/heads/main-next']) {
      expect(planCi({ event: 'push', ref, changed: [...site, ...docs] })).toEqual(full);
    }
  });

  test('plan-on-demand-scope', () => {
    expect(CI_SCOPES).toEqual(['all', 'linux']);
    expect(CI_DEFAULT_SCOPE).toBe('all');
    expect(CI_DISPATCH_EVENT).toBe('workflow_dispatch');
    for (const scope of CI_SCOPES) expect(isCiScope(scope), scope).toBe(true);
    for (const value of ['', 'Linux', 'macos', 'linux ', 'all,linux', 'toString']) expect(isCiScope(value), value).toBe(false);

    // On demand with the `linux` scope: the plan of a pull request that changes Linux-only paths.
    const linuxOnly = planCi({ event: 'pull_request', changed: ['docs/a.md'] });
    expect(linuxOnly.platforms).toBe(false);
    for (const changed of [[], ['docs/a.md'], ['apps/desktop/src/main/index.ts']]) {
      const plan = planCi({ event: CI_DISPATCH_EVENT, changed, scope: 'linux' });
      expect(plan).toEqual(linuxOnly);
      for (const job of [...plan.unit, ...plan.e2e]) expect(job.os, job.id).toBe(RUNNERS.linux);
      expect(plan.unit.length).toBeGreaterThan(0);
      expect(plan.e2e.map((job) => job.shard)).toEqual(shards(CI_E2E_SHARDS.linux));
      // Named or not, the default scope is the full plan.
      expect(planCi({ event: CI_DISPATCH_EVENT, changed, scope: 'all' })).toEqual(full);
      expect(planCi({ event: CI_DISPATCH_EVENT, changed })).toEqual(full);
    }
    // Only a manual run takes its scope from the input.
    for (const event of ['push', 'schedule', 'merge_group', '']) expect(planCi({ event, changed: [], scope: 'linux' }), event).toEqual(full);
    for (const changed of [['docs/a.md'], ['package.json']]) {
      expect(planCi({ event: 'pull_request', changed, scope: 'linux' })).toEqual(planCi({ event: 'pull_request', changed }));
    }
  });

  test('plan-follows-a-pull-requests-files', () => {
    const linuxOnly = ['docs/plans/phase-7.md', 'docs/ui-reference/shot.png', 'semgrep/ipc-sender-guard.yml', 'security/electronegativity-baseline.json', 'website/src/pages/index.astro', 'website/package-lock.json', 'LICENSE', 'README.md', 'CONTRIBUTING.md'];
    for (const file of linuxOnly) expect(isLinuxOnlyPath(file), file).toBe(true);
    for (const changed of [[], linuxOnly, [linuxOnly[0] as string]]) {
      const plan = planCi({ event: 'pull_request', changed });
      expect(plan.platforms).toBe(false);
      expect([...plan.unit, ...plan.e2e].map((job) => job.os)).toSatisfy((list: string[]) => list.length > 0 && list.every((os) => os === RUNNERS.linux));
      // The Linux jobs are the full plan's.
      expect(plan.unit).toEqual(full.unit.filter((job) => job.os === RUNNERS.linux));
      expect(plan.e2e).toEqual(full.e2e.filter((job) => job.os === RUNNERS.linux));
    }

    const everyPlatform = [
      'apps/desktop/package.json',
      'packages/ipc-contract/package.json',
      'apps/desktop/src/main/index.ts',
      'apps/agent-runtime/src/index.ts',
      'apps/backend/src/index.ts',
      'packages/db/src/migrations.ts',
      'specs/ci-pipeline.spec.ts',
      'scripts/ci-plan.mjs',
      '.github/workflows/ci.yml',
      '.github/actions/setup/action.yml',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'package.json',
      'turbo.json',
      'tsconfig.base.json',
      '.gitattributes',
      '.gitignore',
      'a-new-file',
      'new-folder/a.md.ts',
      // Only starts like a listed path.
      'docs.txt',
      'docsx/a.js',
      'LICENSE.txt',
      'LICENSE/a',
      'securityx/a',
      'website-old/a',
      'x/docs/a.js',
      'x/LICENSE',
      // Not plain Markdown.
      'README.mdx',
      'README.md/a',
      '.md/a',
      // As git prints a name it had to quote.
      '"docs/caf\\303\\251.md"',
    ];
    for (const file of everyPlatform) {
      expect(isLinuxOnlyPath(file), file).toBe(false);
      expect(planCi({ event: 'pull_request', changed: [file] }).platforms, file).toBe(true);
      // One such file among Linux-only ones is enough.
      expect(planCi({ event: 'pull_request', changed: [...linuxOnly, file] }).platforms, file).toBe(true);
    }
    // With platforms on, a pull request's plan is the full one without the e2e shards it leaves to main.
    const plan = planCi({ event: 'pull_request', changed: ['package.json'] });
    expect(plan).toEqual(fullPullRequest);
  });

  test('plan-unit-covers-every-suite-once', () => {
    for (const platform of CI_PLATFORMS) {
      const jobs = full.unit.filter((job) => job.os === RUNNERS[platform]);
      const n = CI_UNIT_DESKTOP_SHARDS[platform];
      if (n === 0) {
        expect(jobs.map((job) => [job.scope, job.shard]), platform).toEqual([['all', '']]);
      } else {
        expect(jobs.filter((job) => job.scope === 'packages').map((job) => job.shard), platform).toEqual(['']);
        expect(jobs.filter((job) => job.scope === 'desktop').map((job) => job.shard), platform).toEqual(shards(n));
        expect(jobs.filter((job) => job.scope === 'all'), platform).toEqual([]);
      }
      for (const job of jobs) expect(job.name.startsWith(CI_PLATFORM_LABELS[platform]), job.name).toBe(true);
    }
    // Every job belongs to a platform (throws otherwise), and ids and names are unique.
    for (const job of full.unit) platformOf(job.os);
    expect(new Set(full.unit.map((job) => job.id)).size).toBe(full.unit.length);
    expect(new Set(full.unit.map((job) => job.name)).size).toBe(full.unit.length);
    for (const job of full.unit) expect(job.id, job.id).toMatch(/^[a-z0-9-]+$/);
    // Some platform is sharded and some is not, so both branches above are exercised.
    expect(Object.values(CI_UNIT_DESKTOP_SHARDS).some((n) => n === 0)).toBe(true);
    expect(Object.values(CI_UNIT_DESKTOP_SHARDS).some((n) => n > 1)).toBe(true);
  });

  test('plan-e2e-shards', () => {
    const pullRequest = planCi({ event: 'pull_request', changed: ['package.json'] });
    for (const platform of CI_PLATFORMS) {
      const jobs = full.e2e.filter((job) => job.os === RUNNERS[platform]);
      expect(jobs.map((job) => job.shard), platform).toEqual(shards(CI_E2E_SHARDS[platform]));
      expect(CI_E2E_SHARDS[platform], platform).toBeGreaterThan(0);
      for (const job of jobs) {
        expect(job.gating, job.id).toBe(CI_E2E_GATING[platform]);
        expect(job.name.startsWith(CI_PLATFORM_LABELS[platform]), job.name).toBe(true);
      }
      const inPullRequest = pullRequest.e2e.filter((job) => job.os === RUNNERS[platform]);
      expect(inPullRequest, platform).toEqual(CI_E2E_GATING[platform] && CI_ON_PULL_REQUESTS[platform] ? jobs : []);
    }
    for (const job of full.e2e) platformOf(job.os);
    expect(new Set(full.e2e.map((job) => job.id)).size).toBe(full.e2e.length);
    expect(new Set(full.e2e.map((job) => job.name)).size).toBe(full.e2e.length);
    for (const job of full.e2e) expect(job.id, job.id).toMatch(/^[a-z0-9-]+$/);
    // Every platform gates: a failed shard fails the run.
    expect(CI_E2E_GATING).toEqual({ linux: true, macos: true, windows: true });
    // A pull request leaves macOS's jobs (unit, e2e, package) to main, tags and runs on demand.
    expect(CI_ON_PULL_REQUESTS).toEqual({ linux: true, macos: false, windows: true });
    // `macos` is on exactly when a plan has macOS jobs: never in a pull request, never without `platforms`.
    expect(full.macos).toBe(true);
    for (const plan of [full, pullRequest, planCi({ event: 'pull_request', changed: ['docs/a.md'] }), planCi({ event: 'workflow_dispatch', changed: [], scope: 'linux' })]) {
      expect(plan.unit.some((job) => job.os === RUNNERS.macos)).toBe(plan.macos);
      expect(plan.e2e.some((job) => job.os === RUNNERS.macos)).toBe(plan.macos);
      expect(plan.macos && !plan.platforms).toBe(false);
    }
    expect(full.e2e.every((job) => job.gating)).toBe(true);

    // A platform switched off (while its suite is repaired): out of a pull request's plan, in every
    // other plan with `gating` off; the other platforms and the unit jobs are untouched.
    for (const off of CI_PLATFORMS) {
      const e2eGating = { ...CI_E2E_GATING, [off]: false };
      const offJobs = full.e2e.filter((job) => job.os === RUNNERS[off]).map((job) => ({ ...job, gating: false }));
      const others = full.e2e.filter((job) => job.os !== RUNNERS[off]);
      const inPush = planCi({ event: 'push', changed: [], e2eGating });
      expect(inPush.e2e.filter((job) => job.os === RUNNERS[off]), off).toEqual(offJobs);
      expect(inPush.e2e.filter((job) => job.os !== RUNNERS[off]), off).toEqual(others);
      const inPull = planCi({ event: 'pull_request', changed: ['package.json'], e2eGating });
      expect(inPull.e2e, off).toEqual(others.filter((job) => job.os !== RUNNERS.macos));
      expect(inPull.unit, off).toEqual(fullPullRequest.unit);
      expect(planCi({ event: 'workflow_dispatch', changed: [], e2eGating }).e2e, off).toEqual(inPush.e2e);
    }
  });

  test('plan-macos-host', () => {
    // Blacksmith's smallest Apple Silicon runner by default, at GitHub's macOS version; GitHub's own on request.
    expect(CI_MACOS_HOSTS).toEqual({ blacksmith: 'blacksmith-6vcpu-macos-15', github: 'macos-15' });
    expect(CI_MACOS_HOSTS.github).toBe(CI_RUNNERS.macos);
    expect(CI_DEFAULT_MACOS_HOST).toBe('blacksmith');
    expect(full.macosRunner).toBe(CI_MACOS_HOSTS.blacksmith);
    expect(planCi({ event: 'push', changed: [], macosHost: 'blacksmith' })).toEqual(full);
    // The host changes the runner of macOS's jobs and nothing else.
    const onGithub = planCi({ event: 'push', changed: [], macosHost: 'github' });
    const moved = <T extends { os: string }>(jobs: readonly T[]) => jobs.map((job) => (job.os === RUNNERS.macos ? { ...job, os: CI_RUNNERS.macos } : job));
    expect(onGithub).toEqual({ ...full, macosRunner: CI_RUNNERS.macos, unit: moved(full.unit), e2e: moved(full.e2e) });
    expect(onGithub.unit.filter((job) => job.os === CI_RUNNERS.macos)).toHaveLength(1);
    expect(onGithub.e2e.filter((job) => job.os === CI_RUNNERS.macos)).toHaveLength(CI_E2E_SHARDS.macos);
    // A plan without macOS jobs has none on either host: no pull request's code reaches the paid runner.
    for (const macosHost of ['blacksmith', 'github'] as const) {
      for (const plan of [planCi({ event: 'pull_request', changed: ['package.json'], macosHost }), planCi({ event: 'workflow_dispatch', changed: [], scope: 'linux', macosHost })]) {
        expect(plan.macos).toBe(false);
        for (const job of [...plan.unit, ...plan.e2e]) expect(Object.values(CI_MACOS_HOSTS), job.id).not.toContain(job.os);
        expect(plan.macosRunner).toBe(CI_MACOS_HOSTS[macosHost]);
      }
    }
    for (const value of ['blacksmith', 'github']) expect(isCiMacosHost(value), value).toBe(true);
    for (const value of ['', 'Github', 'macos-15', 'blacksmith ', 'toString', 'constructor']) expect(isCiMacosHost(value), value).toBe(false);
  });

  test('plan-fits-the-macos-limit', () => {
    const macos = [...full.unit, ...full.e2e].filter((job) => job.os === RUNNERS.macos);
    expect(macos.length).toBeGreaterThan(0);
    // What GitHub starts at once without a wait. `package-macos` comes after the unit job.
    expect(macos.length).toBeLessThanOrEqual(CI_MACOS_AT_ONCE);
    expect(CI_AFTER_UNIT_JOBS).toEqual(['package-macos']);
  });
});

describe('ciRetry', () => {
  const passed = { name: 'Lint', conclusion: 'success', steps: 9 };
  const skipped = { name: 'Draft GitHub Release', conclusion: 'skipped', steps: 0 };
  const lost = { name: 'E2E · macOS 1/2', conclusion: 'cancelled', steps: 0 };
  const verdict = { name: CI_VERDICT_NAME, conclusion: 'failure', steps: 7 };

  test('retry-only-lost-jobs', () => {
    const run = { conclusion: 'failure', attempt: 1, jobs: [passed, skipped, lost, { ...lost, name: 'Package · macOS arm64' }, verdict] };
    expect(ciRetry(run)).toMatchObject({ retry: true, lost: ['E2E · macOS 1/2', 'Package · macOS arm64'] });
    // The Linux-only verdict is left out the same way.
    expect(ciRetry({ ...run, jobs: [passed, { ...lost, name: 'E2E · Linux 2/4' }, { ...verdict, name: CI_LINUX_VERDICT_NAME }] }).retry).toBe(true);

    // A job that ran: failed, cancelled part-way or timed out. Never run again, with or without a lost one.
    for (const ran of [{ name: 'E2E · Windows 2/4', conclusion: 'failure', steps: 12 }, { name: 'Unit · macOS', conclusion: 'cancelled', steps: 3 }, { name: 'Unit · macOS', conclusion: 'timed_out', steps: 6 }, { name: 'Unit · macOS', conclusion: null, steps: 0 }]) {
      for (const jobs of [[passed, lost, ran, verdict], [passed, ran, verdict]]) {
        const decision = ciRetry({ conclusion: 'failure', attempt: 1, jobs });
        expect(decision.retry, ran.conclusion ?? 'null').toBe(false);
      }
      expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs: [lost, ran, verdict] }).reason).toContain(ran.name);
    }
    // Only the verdict failed (a plan problem), or nothing did.
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs: [passed, verdict] }).retry).toBe(false);
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs: [] }).retry).toBe(false);
  });

  test('retry-needs-a-failed-run-with-attempts-left', () => {
    const jobs = [passed, lost, verdict];
    // A superseded or stopped run is `cancelled`, and its jobs look lost: it is left alone.
    for (const conclusion of ['cancelled', 'success', 'skipped', '']) expect(ciRetry({ conclusion, attempt: 1, jobs }).retry, conclusion).toBe(false);
    expect(CI_RETRY_MAX_ATTEMPTS).toBe(4);
    for (let attempt = 1; attempt <= CI_RETRY_MAX_ATTEMPTS + 2; attempt += 1) {
      expect(ciRetry({ conclusion: 'failure', attempt, jobs }).retry, String(attempt)).toBe(attempt < CI_RETRY_MAX_ATTEMPTS);
    }
    for (const attempt of [0, -1, 1.5, Number.NaN]) expect(ciRetry({ conclusion: 'failure', attempt, jobs }).retry, String(attempt)).toBe(false);
  });

  test('retry-leaves-a-superseded-run', () => {
    const jobs = [passed, lost, verdict];
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs, superseded: false }).retry).toBe(true);
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs, superseded: true })).toMatchObject({ retry: false, lost: [lost.name] });
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs, stale: true }).retry).toBe(false);
    // A job that ran and failed under a lost job's name is still a real failure.
    expect(ciRetry({ conclusion: 'failure', attempt: 1, jobs: [lost, { ...lost, conclusion: 'failure', steps: 4 }, verdict] }).retry).toBe(false);
    const run = { event: 'pull_request', number: 7, headRepository: 1 };
    const older = { number: 6, headRepository: 1 };
    const newer = { number: 8, headRepository: 1 };
    expect(ciRunSuperseded(run, [older, { ...run }])).toBe(false);
    expect(ciRunSuperseded(run, [older, newer])).toBe(true);
    // A fork's branch of the same name is another pull request.
    expect(ciRunSuperseded(run, [{ number: 8, headRepository: 2 }, { number: 9, headRepository: null }])).toBe(false);
    // Runs on main, on a tag and on demand complete whatever comes after.
    for (const event of ['push', 'workflow_dispatch']) expect(ciRunSuperseded({ ...run, event }, [newer]), event).toBe(false);
  });

  test('retry-script', async () => {
    /** The script's `main` (it is plain JavaScript; this is the part the test uses). */
    type Retry = (argv: readonly string[], options: { env: Readonly<Record<string, string | undefined>>; fetch?: typeof fetch; stdout?: (line: string) => void; stderr?: (line: string) => void }) => Promise<number>;
    const { main: retry } = (await import(pathToFileURL(path.join(ROOT, 'scripts/ci-retry.mjs')).href)) as { main: Retry };
    const env = { GITHUB_REPOSITORY: 'SnowOpsHQ/frost', RUN_ID: '42', RUN_ATTEMPT: '2', RUN_CONCLUSION: 'failure', GITHUB_TOKEN: 'token' };
    const api = (jobs: readonly object[], rerun = 201, later: readonly object[] = [], now: object = {}) => {
      const calls: { url: string; method: string; authorization: string | undefined }[] = [];
      const fetch = (async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
        calls.push({ url, method: init?.method ?? 'GET', authorization: init?.headers?.['authorization'] });
        if (init?.method === 'POST') return { ok: rerun === 201, status: rerun, json: async () => ({}) };
        if (url.endsWith('/actions/runs/42')) return { ok: true, status: 200, json: async () => ({ event: 'pull_request', head_branch: 'fix/a b', workflow_id: 9, run_number: 7, head_repository: { id: 1 }, run_attempt: 2, status: 'completed', conclusion: 'failure', ...now }) };
        if (url.includes('/actions/workflows/9/runs?')) return { ok: true, status: 200, json: async () => ({ workflow_runs: [{ run_number: 7, head_branch: 'fix/a b', head_repository: { id: 1 } }, ...later] }) };
        return { ok: true, status: 200, json: async () => ({ jobs }) };
      }) as unknown as typeof globalThis.fetch;
      return { calls, fetch };
    };
    const listed = [{ name: 'Lint', conclusion: 'success', steps: [{}] }, { name: 'E2E · macOS 1/2', conclusion: 'cancelled', steps: [] }, { name: CI_VERDICT_NAME, conclusion: 'failure', steps: [{}] }];
    const jobsUrl = 'https://api.github.com/repos/SnowOpsHQ/frost/actions/runs/42/attempts/2/jobs?per_page=100&page=1';
    const rerunUrl = 'https://api.github.com/repos/SnowOpsHQ/frost/actions/runs/42/rerun-failed-jobs';
    const out: string[] = [];
    const quiet = { stdout: (line: string) => void out.push(line), stderr: (line: string) => void out.push(line) };

    // Lost jobs only: it lists that attempt's jobs, then asks for the failed ones again.
    const lostOnly = api(listed);
    expect(await retry([], { env, fetch: lostOnly.fetch, ...quiet })).toBe(0);
    const runsUrl = 'https://api.github.com/repos/SnowOpsHQ/frost/actions/workflows/9/runs?event=pull_request&branch=fix%2Fa+b&per_page=100';
    expect(lostOnly.calls).toEqual([
      { url: jobsUrl, method: 'GET', authorization: 'Bearer token' },
      { url: 'https://api.github.com/repos/SnowOpsHQ/frost/actions/runs/42', method: 'GET', authorization: 'Bearer token' },
      { url: runsUrl, method: 'GET', authorization: 'Bearer token' },
      { url: rerunUrl, method: 'POST', authorization: 'Bearer token' },
    ]);
    // A newer run of the same pull request: nothing is asked for, or the re-run would cancel it.
    const superseded = api(listed, 201, [{ run_number: 8, head_branch: 'fix/a b', head_repository: { id: 1 } }]);
    expect(await retry([], { env, fetch: superseded.fetch, ...quiet })).toBe(0);
    expect(superseded.calls.map((call) => call.method)).toEqual(['GET', 'GET', 'GET']);
    expect(out.at(-1)).toContain('newer run');
    // The run moved on (re-run already, running again, or passed since): GitHub re-runs a run, not an attempt.
    for (const now of [{ run_attempt: 3 }, { status: 'in_progress', conclusion: null }, { conclusion: 'success' }]) {
      const late = api(listed, 201, [], now);
      expect(await retry([], { env, fetch: late.fetch, ...quiet }), JSON.stringify(now)).toBe(0);
      expect(late.calls.map((call) => call.method), JSON.stringify(now)).toEqual(['GET', 'GET']);
      expect(out.at(-1)).toContain('moved on');
    }
    // A run on main is never superseded: its runs are not listed.
    const onMain = api(listed, 201, [{ run_number: 8, head_branch: 'fix/a b', head_repository: { id: 1 } }], { event: 'push' });
    expect(await retry([], { env, fetch: onMain.fetch, ...quiet })).toBe(0);
    expect(onMain.calls.map((call) => call.method)).toEqual(['GET', 'GET', 'POST']);
    expect(out).toContain('lost: E2E · macOS 1/2');
    // A dry run, a real failure and a spent run ask for nothing.
    const dry = api(listed);
    expect(await retry(['--dry-run'], { env, fetch: dry.fetch, ...quiet })).toBe(0);
    const real = api([...listed, { name: 'E2E · Linux 1/4', conclusion: 'failure', steps: [{}] }]);
    expect(await retry([], { env, fetch: real.fetch, ...quiet })).toBe(0);
    const spent = api(listed);
    expect(await retry([], { env: { ...env, RUN_ATTEMPT: String(CI_RETRY_MAX_ATTEMPTS) }, fetch: spent.fetch, ...quiet })).toBe(0);
    for (const { calls } of [dry, real, spent]) expect(calls.map((call) => call.method)).not.toContain('POST');
    // A refused re-run and a bad environment fail the step; nothing is asked of an unnamed run.
    expect(await retry([], { env, fetch: api(listed, 403).fetch, ...quiet })).toBe(1);
    for (const bad of [{ RUN_ID: '' }, { RUN_ID: '42/../7' }, { RUN_ATTEMPT: 'x' }, { GITHUB_REPOSITORY: 'frost' }]) {
      const none = api(listed);
      expect(await retry([], { env: { ...env, ...bad }, fetch: none.fetch, ...quiet }), JSON.stringify(bad)).toBe(1);
      expect(none.calls).toEqual([]);
    }
    expect(await retry(['--now'], { env, fetch: api(listed).fetch, ...quiet })).toBe(2);
  });
});

describe('ciVerdict', () => {
  const all = (result: string, platformResult = result) =>
    Object.fromEntries([...CI_ALWAYS_JOBS.map((job) => [job, { result }] as const), ...CI_PLATFORM_JOBS.map((job) => [job, { result: platformResult }] as const)]);

  test('verdict-passes-a-full-run', () => {
    expect(ciVerdict({ needs: all('success'), platforms: 'true', macos: 'true' })).toEqual({ ok: true, problems: [] });
    // `needs` as the workflow gives it: each job also carries its outputs.
    const needs = { ...all('success'), preflight: { result: 'success', outputs: { platforms: 'true', unit: '{}', e2e: '{}' } } };
    expect(ciVerdict({ needs, platforms: 'true', macos: 'true' }).ok).toBe(true);
  });

  test('verdict-passes-a-linux-only-run', () => {
    expect(ciVerdict({ needs: all('success', 'skipped'), platforms: 'false', macos: 'false' })).toEqual({ ok: true, problems: [] });
  });

  test('verdict-passes-a-pull-request-without-macos', () => {
    const needs = { ...all('success'), ...Object.fromEntries(CI_MACOS_JOBS.map((job) => [job, { result: 'skipped' }])) };
    expect(ciVerdict({ needs, platforms: 'true', macos: 'false' })).toEqual({ ok: true, problems: [] });
    for (const job of CI_MACOS_JOBS) {
      // Run although the plan skips it; skipped although the plan runs it.
      expect(ciVerdict({ needs: all('success'), platforms: 'true', macos: 'false' }).problems, job).toEqual([expect.stringContaining(`${job}: success`)]);
      expect(ciVerdict({ needs, platforms: 'true', macos: 'true' }).problems, job).toEqual([expect.stringContaining(`${job}: skipped`)]);
    }
    // The other platform jobs still have to pass.
    for (const job of CI_PLATFORM_JOBS.filter((id) => !(CI_MACOS_JOBS as readonly string[]).includes(id))) {
      expect(ciVerdict({ needs: { ...needs, [job]: { result: 'skipped' } }, platforms: 'true', macos: 'false' }).ok, job).toBe(false);
    }
    // The answer is 'true' or 'false', and never on with platforms off.
    for (const macos of ['', 'True', '1']) expect(ciVerdict({ needs: all('success'), platforms: 'true', macos }).problems.join('\n'), macos).toContain('macos');
    expect(ciVerdict({ needs: all('success', 'skipped'), platforms: 'false', macos: 'true' }).ok).toBe(false);
  });

  test('verdict-fails-anything-else', () => {
    const fails = (needs: Record<string, { result?: unknown } | undefined>, platforms: string, job: string) => {
      const verdict = ciVerdict({ needs, platforms, macos: platforms });
      expect(verdict.ok, job).toBe(false);
      expect(verdict.problems.some((problem) => problem.startsWith(`${job}:`)), `${job}: ${verdict.problems.join('; ')}`).toBe(true);
      return verdict.problems;
    };
    for (const job of [...CI_ALWAYS_JOBS, ...CI_PLATFORM_JOBS]) {
      for (const result of ['failure', 'cancelled']) {
        // Exactly that job is the problem.
        expect(fails({ ...all('success'), [job]: { result } }, 'true', job)).toHaveLength(1);
      }
      // Missing from `needs`, or present without a result.
      const { [job]: _removed, ...rest } = all('success');
      expect(fails(rest, 'true', job)).toEqual([expect.stringContaining('missing')]);
      fails({ ...all('success'), [job]: undefined }, 'true', job);
      fails({ ...all('success'), [job]: {} }, 'true', job);
      fails({ ...all('success'), [job]: { result: 7 } }, 'true', job);
    }
    for (const job of CI_ALWAYS_JOBS) {
      fails({ ...all('success'), [job]: { result: 'skipped' } }, 'true', job);
      fails({ ...all('success', 'skipped'), [job]: { result: 'skipped' } }, 'false', job);
    }
    for (const job of CI_PLATFORM_JOBS) {
      // Skipped although the plan runs it; run although the plan skips it.
      fails({ ...all('success'), [job]: { result: 'skipped' } }, 'true', job);
      fails({ ...all('success', 'skipped'), [job]: { result: 'success' } }, 'false', job);
    }
    // A name that only `Object.prototype` has is still missing.
    const empty = ciVerdict({ needs: {}, platforms: 'true', macos: 'true' });
    expect(empty.problems).toHaveLength(CI_ALWAYS_JOBS.length + CI_PLATFORM_JOBS.length);
    expect(ciVerdict({ needs: Object.create({ preflight: { result: 'success' } }) as Record<string, { result: string }>, platforms: 'true', macos: 'true' }).problems).toContain('preflight: missing');
    // A job outside both lists must have succeeded too.
    fails({ ...all('success'), extra: { result: 'failure' } }, 'true', 'extra');
    fails({ ...all('success'), extra: { result: 'skipped' } }, 'true', 'extra');
    expect(ciVerdict({ needs: { ...all('success'), extra: { result: 'success' } }, platforms: 'true', macos: 'true' }).ok).toBe(true);
    // The plan's answer is 'true' or 'false' and nothing else.
    for (const platforms of ['', 'True', 'yes', '1', ' true']) {
      const verdict = ciVerdict({ needs: all('success'), platforms, macos: 'true' });
      expect(verdict.ok, platforms).toBe(false);
      expect(verdict.problems.join('\n'), platforms).toContain('platforms');
    }
  });
});

describe('scripts/ci-plan.mjs', () => {
  function run(argv: string[], env: Record<string, string | undefined>, stdin?: string) {
    const out: string[] = [];
    const err: string[] = [];
    const files = new Map<string, string>();
    let reads = 0;
    const code = cli.main(argv, {
      env,
      stdin: () => {
        reads += 1;
        return stdin ?? '';
      },
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
      append: (file, text) => files.set(file, (files.get(file) ?? '') + text),
    });
    return { code, out, err, files, reads };
  }

  test('plan-cli-writes-the-outputs', () => {
    const expected = (plan: ReturnType<typeof planCi>) => [`platforms=${plan.platforms}`, `macos=${plan.macos}`, `macos-runner=${plan.macosRunner}`, `unit=${JSON.stringify({ include: plan.unit })}`, `e2e=${JSON.stringify({ include: plan.e2e })}`];

    const linuxOnly = run(['plan'], { GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' }, 'README.md\r\n\nLICENSE\r\ndocs/a.md\n');
    // (A line's `\r` left on would make `README.md` and `LICENSE` other files, and so every platform's.)
    const linuxOnlyPlan = planCi({ event: 'pull_request', changed: ['README.md', 'LICENSE', 'docs/a.md'] });
    expect(linuxOnly.code).toBe(0);
    expect(linuxOnly.out).toEqual(expected(linuxOnlyPlan));
    expect(linuxOnly.out[0]).toBe('platforms=false');
    expect(linuxOnly.files.get('out')).toBe(`${expected(linuxOnlyPlan).join('\n')}\n`);
    expect(linuxOnly.err).toEqual([]);
    // Each output is one line: a value with a newline would end the output early.
    for (const line of linuxOnly.out) expect(line).not.toMatch(/[\r\n]/);
    const summary = linuxOnly.files.get('summary') ?? '';
    expect(summary).toContain('**skipped**');
    for (const job of linuxOnlyPlan.unit) expect(summary).toContain(`| Unit · ${job.name} | ${job.os} |`);
    for (const job of linuxOnlyPlan.e2e) expect(summary).toContain(`| E2E · ${job.name} | ${job.os} | ${job.shard} | yes |`);

    const app = run(['plan'], { GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: 'out' }, 'docs/a.md\napps/desktop/package.json\n');
    expect(app.out).toEqual(expected(planCi({ event: 'pull_request', changed: ['docs/a.md', 'apps/desktop/package.json'] })));
    expect(app.out[0]).toBe('platforms=true');
    expect([...app.files.keys()]).toEqual(['out']);

    const main = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_STEP_SUMMARY: 'summary' };
    const paths = 'website/src/lib/release.ts\0apps/desktop/README.md\0specs/website.feature.md\0docs/café.md\0';
    const merged = run(['plan'], main, paths);
    expect(merged.out).toEqual(expected(linuxOnlyPlan));
    expect(merged.files.get('summary')).toContain('**skipped** (4 changed file(s)');
    expect(run(['plan'], main, '').out).toEqual(expected(full));
    expect(run(['plan'], main, 'apps/code.ts\0docs/moved.md\0').out).toEqual(expected(full));
    expect(run(['plan'], main, 'apps/code.ts\nwebsite/a.js\0').out).toEqual(expected(full));
    const tag = run(['plan'], { ...main, GITHUB_REF: 'refs/tags/v0.1.0-alpha.3' }, paths);
    expect(tag.reads).toBe(0);
    expect(tag.out).toEqual(expected(full));

    // A push without a known ref uses the full plan without reading stdin.
    const push = run(['plan'], { GITHUB_EVENT_NAME: 'push' }, 'docs/a.md\n');
    expect(push.code).toBe(0);
    expect(push.out).toEqual(expected(full));
    expect(push.reads).toBe(0);
    expect(push.files.size).toBe(0);
    expect(app.reads).toBe(1);
    const pushSummary = run(['plan'], { GITHUB_EVENT_NAME: 'push', GITHUB_STEP_SUMMARY: 'summary' }).files.get('summary') ?? '';
    expect(pushSummary).toContain('**run**');
    for (const job of full.e2e) expect(pushSummary).toContain(`| E2E · ${job.name} | ${job.os} | ${job.shard} | ${job.gating ? 'yes' : 'no'} |`);

    // The matrices are what the workflow's `fromJSON` reads.
    const unit = JSON.parse((push.out.find((line) => line.startsWith('unit=')) ?? '').slice('unit='.length)) as { include: unknown[] };
    expect(unit.include).toEqual(full.unit);

    // A run on demand: the scope comes from `CI_SCOPE_ENV`; empty (no input given) is the default.
    expect(CI_SCOPE_ENV).toBe('CI_SCOPE');
    const onDemand = run(['plan'], { GITHUB_EVENT_NAME: CI_DISPATCH_EVENT, [CI_SCOPE_ENV]: 'linux', GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' }, 'apps/a.ts\n');
    expect(onDemand.code).toBe(0);
    expect(onDemand.out).toEqual(expected(linuxOnlyPlan));
    expect(onDemand.files.get('out')).toBe(`${expected(linuxOnlyPlan).join('\n')}\n`);
    expect(onDemand.reads).toBe(0);
    expect(onDemand.files.get('summary')).toContain('**skipped** (this `workflow_dispatch` run asked for the Linux jobs only)');
    for (const scope of [undefined, '', 'all']) expect(run(['plan'], { GITHUB_EVENT_NAME: CI_DISPATCH_EVENT, [CI_SCOPE_ENV]: scope }).out, String(scope)).toEqual(expected(full));
    // Any other event ignores it.
    expect(run(['plan'], { GITHUB_EVENT_NAME: 'push', [CI_SCOPE_ENV]: 'linux' }).out).toEqual(expected(full));
    expect(run(['plan'], { GITHUB_EVENT_NAME: 'pull_request', [CI_SCOPE_ENV]: 'linux' }, 'apps/a.ts\n').out[0]).toBe('platforms=true');

    // Who runs macOS's jobs comes from `CI_MACOS_HOST_ENV`; empty (the repository variable is not set) is the default.
    expect(CI_MACOS_HOST_ENV).toBe('CI_MACOS_HOST');
    for (const host of [undefined, '', 'blacksmith']) expect(run(['plan'], { GITHUB_EVENT_NAME: 'push', [CI_MACOS_HOST_ENV]: host }).out, String(host)).toEqual(expected(full));
    const onGithub = run(['plan'], { GITHUB_EVENT_NAME: 'push', [CI_MACOS_HOST_ENV]: 'github', GITHUB_STEP_SUMMARY: 'summary' });
    expect(onGithub.out).toEqual(expected(planCi({ event: 'push', changed: [], macosHost: 'github' })));
    expect(onGithub.out[2]).toBe(`macos-runner=${CI_RUNNERS.macos}`);
    expect(onGithub.files.get('summary')).toContain(`| Unit · macOS | ${CI_RUNNERS.macos} |`);
    expect(run(['plan'], { GITHUB_EVENT_NAME: 'push' }).out[2]).toBe(`macos-runner=${CI_MACOS_HOSTS.blacksmith}`);
  });

  test('plan-cli-refuses-bad-input', () => {
    for (const event of [undefined, '', 'Pull_Request', 'push\nplatforms=true', 'pull request', '_push']) {
      const result = run(['plan'], { GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' }, 'docs/a.md\n');
      expect(result.code, String(event)).toBe(1);
      expect(result.out, String(event)).toEqual([]);
      expect(result.files.size, String(event)).toBe(0);
      expect(result.err.join('\n'), String(event)).toContain('GITHUB_EVENT_NAME');
    }
    // A scope that is not one: refused whatever the event, never read as some plan.
    for (const scope of ['Linux', 'macos', 'none', 'linux\nplatforms=true', ' linux']) {
      for (const event of [CI_DISPATCH_EVENT, 'push']) {
        const result = run(['plan'], { GITHUB_EVENT_NAME: event, [CI_SCOPE_ENV]: scope, GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' });
        expect(result.code, scope).toBe(1);
        expect(result.out, scope).toEqual([]);
        expect(result.files.size, scope).toBe(0);
        expect(result.err.join('\n'), scope).toContain(CI_SCOPE_ENV);
      }
    }
    // A host that is not one: refused whatever the event, never used as a runner's name.
    for (const host of ['Github', 'macos-15', 'self-hosted', 'github\nmacos=true', ' github', 'toString']) {
      for (const event of ['push', 'pull_request']) {
        const result = run(['plan'], { GITHUB_EVENT_NAME: event, [CI_MACOS_HOST_ENV]: host, GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' }, 'docs/a.md\n');
        expect(result.code, host).toBe(1);
        expect(result.out, host).toEqual([]);
        expect(result.files.size, host).toBe(0);
        expect(result.err.join('\n'), host).toContain(CI_MACOS_HOST_ENV);
      }
    }
    for (const argv of [[], ['plans'], ['plan', 'extra'], ['verdict', 'extra'], ['--help']]) {
      const result = run(argv, { GITHUB_EVENT_NAME: 'push', GITHUB_OUTPUT: 'out' });
      expect(result.code, argv.join(' ')).toBe(2);
      expect(result.err.join('\n'), argv.join(' ')).toContain('usage:');
      expect(result.out).toEqual([]);
      expect(result.files.size).toBe(0);
    }
  });

  test('verdict-cli-exit-codes', () => {
    const needs = Object.fromEntries([...CI_ALWAYS_JOBS, ...CI_PLATFORM_JOBS].map((job) => [job, { result: 'success' }]));
    const passed = run(['verdict'], { NEEDS: JSON.stringify(needs), PLATFORMS: 'true', MACOS: 'true' });
    expect(passed.code).toBe(0);
    expect(passed.out).toEqual([...Object.keys(needs).map((job) => `${job}: success`), 'CI passed.']);
    expect(passed.err).toEqual([]);

    const failed = run(['verdict'], { NEEDS: JSON.stringify({ ...needs, unit: { result: 'failure' }, lint: {} }), PLATFORMS: 'true', MACOS: 'true' });
    expect(failed.code).toBe(1);
    expect(failed.out).toContain('unit: failure');
    expect(failed.out).toContain('lint: missing');
    expect(failed.out).not.toContain('CI passed.');
    expect(failed.err).toEqual(['ci-plan: lint: missing', 'ci-plan: unit: failure']);

    // The plan's answer decides what the package jobs must have done.
    expect(run(['verdict'], { NEEDS: JSON.stringify(needs), PLATFORMS: 'false', MACOS: 'false' }).code).toBe(1);
    expect(run(['verdict'], { NEEDS: JSON.stringify(needs) }).code).toBe(1);

    for (const value of [undefined, '', 'not json', '[]', 'null', '"x"', '7']) {
      const result = run(['verdict'], { NEEDS: value, PLATFORMS: 'true', MACOS: 'true' });
      expect(result.code, String(value)).toBe(1);
      expect(result.err.join('\n'), String(value)).toContain('NEEDS');
      expect(result.out, String(value)).toEqual([]);
    }
  });

  test('cli-runs-under-node', () => {
    // No loader, no install: the workflow runs it right after checkout.
    const result = spawnSync(process.execPath, [SCRIPT, 'plan'], { cwd: ROOT, env: { PATH: process.env['PATH'], GITHUB_EVENT_NAME: 'pull_request' }, input: 'docs/a.md\n', encoding: 'utf8', timeout: 30_000 });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const plan = planCi({ event: 'pull_request', changed: ['docs/a.md'] });
    expect(result.stdout.split('\n').filter(Boolean)).toEqual([`platforms=false`, `macos=false`, `macos-runner=${plan.macosRunner}`, `unit=${JSON.stringify({ include: plan.unit })}`, `e2e=${JSON.stringify({ include: plan.e2e })}`]);

    const usage = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, env: { PATH: process.env['PATH'] }, encoding: 'utf8', timeout: 30_000 });
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain('usage:');
  });
});
