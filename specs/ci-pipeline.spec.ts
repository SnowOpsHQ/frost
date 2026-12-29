/**
 * The CI pipeline's plan and verdict (`.github/workflows/ci.yml`). The workflow's `preflight` job
 * runs `scripts/ci-plan.mjs plan`, which prints `planCi()` as the matrices of the `unit` and `e2e`
 * jobs, the `platforms` and `macos` switches of the package jobs and the runner of the macOS one; its last job, `ci-passed`, runs
 * `scripts/ci-plan.mjs verdict`, which is `ciVerdict()`. Checked by
 * `apps/desktop/src/__tests__/ci-plan.test.ts` (this file and the script) and
 * `apps/desktop/src/__tests__/ci-workflows.test.ts` (the workflow). Acceptance list:
 * `ci-pipeline.feature.md`. `ciRetry()` is what `scripts/ci-retry.mjs` asks for
 * `.github/workflows/ci-retry.yml`.
 *
 * Self-contained (no imports, erasable TypeScript only) so the script can load it with Node's
 * built-in type stripping.
 */

/**
 * GitHub's own runner image of each platform. Pinned images, never `-latest`. macOS's unit, e2e and
 * package jobs run on `CI_MACOS_HOSTS`' image instead; the signing job stays on this one.
 */
export const CI_RUNNERS = { linux: 'ubuntu-24.04', macos: 'macos-15', windows: 'windows-2025' } as const;
export type CiPlatform = keyof typeof CI_RUNNERS;
export const CI_PLATFORMS = ['linux', 'macos', 'windows'] as const satisfies readonly CiPlatform[];

/**
 * Who runs macOS's unit, e2e and package jobs, and on which image. `blacksmith`: Blacksmith's paid
 * Apple Silicon runner (its GitHub App is installed on the repository), the same macOS version as
 * GitHub's image and its smallest size: the e2e suite runs one worker, so more cores would not
 * shorten it. `github`: GitHub's free runner, which a run on `main` often waited minutes for or
 * lost (`CI_MACOS_AT_ONCE`): each of the three runs on `main` from 2026-12-25 to 2026-12-27 lost a
 * macOS job at least once and took two or three attempts, 31 to 64 minutes in all.
 *
 * Only runs that are not pull requests have macOS jobs (`CI_ON_PULL_REQUESTS`), so no pull
 * request's code, a fork's included, runs on the paid runner. The signing job (`CI_MAC_SIGN_JOB`)
 * is not one of these jobs: its secrets stay on GitHub's runner.
 */
export const CI_MACOS_HOSTS = { blacksmith: 'blacksmith-6vcpu-macos-15', github: CI_RUNNERS.macos } as const;
export type CiMacosHost = keyof typeof CI_MACOS_HOSTS;

/** The host when `CI_MACOS_HOST_ENV` names none. */
export const CI_DEFAULT_MACOS_HOST: CiMacosHost = 'blacksmith';

/**
 * The repository variable (Settings → Secrets and variables → Actions → Variables) that names the
 * host, and the environment variable `preflight` passes it in. Unset or empty:
 * `CI_DEFAULT_MACOS_HOST`. Set to `github`, the next run is back on GitHub's runners with no change
 * to a file: `gh variable set CI_MACOS_HOST --body github`.
 */
export const CI_MACOS_HOST_ENV = 'CI_MACOS_HOST';

export function isCiMacosHost(value: string): value is CiMacosHost {
  return Object.hasOwn(CI_MACOS_HOSTS, value);
}

/** How a platform is written in a job's name. */
export const CI_PLATFORM_LABELS = { linux: 'Linux', macos: 'macOS', windows: 'Windows' } as const satisfies Record<CiPlatform, string>;

/**
 * How many jobs share `@app/desktop`'s unit tests (`vitest run --shard=<i>/<n>`) on each platform.
 * The other workspaces' tests then run in one more job (`packages`). `0`: a single job runs every
 * workspace's tests (`turbo run test`).
 *
 * macOS is `0` so that its unit job and its e2e shards are `CI_MACOS_AT_ONCE` jobs. Windows has the
 * most shards because the desktop suite takes over twice as long
 * there (file-backed SQLite syncs every write).
 */
export const CI_UNIT_DESKTOP_SHARDS = { linux: 2, macos: 0, windows: 3 } as const satisfies Record<CiPlatform, number>;

/**
 * How many macOS jobs a run asks for at once, sized for GitHub's runners so that a run still fits
 * them with `CI_MACOS_HOST_ENV` set to `github`. GitHub's Free plan, which the organisation is on,
 * allows five (and twenty jobs in all), but in practice starts about three and makes the rest wait:
 * over 80 runs (2026-12-22 to 2026-12-25) a macOS job asked for while at most three were in flight
 * started within seconds, and of those asked for beyond that, half were cancelled after 15 minutes
 * without ever getting a runner ("The job was not acquired by Runner of type hosted"). So the unit
 * job and the e2e shards are three, and `CI_AFTER_UNIT_JOBS` start once the unit jobs are done.
 */
export const CI_MACOS_AT_ONCE = 3;

/**
 * How many jobs share the e2e suite (`playwright test --shard=<i>/<n>`) on each platform. macOS has
 * two so that a run stays within `CI_MACOS_AT_ONCE`.
 */
export const CI_E2E_SHARDS = { linux: 4, macos: 2, windows: 4 } as const satisfies Record<CiPlatform, number>;

/**
 * Whether a failed e2e shard fails its job, and so the run. Every platform does (Windows since
 * 2026-11-13, once its harness issues were fixed), in the runs that have its shards
 * (`CI_ON_PULL_REQUESTS`). A platform set to `false` here, for the time its
 * suite is being repaired, reports a failed shard as a warning instead and has no e2e job in a
 * pull request's plan.
 */
export const CI_E2E_GATING: Readonly<Record<CiPlatform, boolean>> = { linux: true, macos: true, windows: true };

/**
 * Whether a pull request runs a platform's jobs (unit, e2e, package). macOS's do not: GitHub's free
 * macOS runners are scarce, and over two days of runs (2026-12-22 to 2026-12-25) a macOS job waited
 * 5 to 10 minutes for one, or was cancelled without one, on about every second run. A pull request
 * with a single macOS unit job took 20 minutes (run 51731189125), 8 of them for everything on Linux
 * and Windows. macOS's jobs run in every other run that covers every platform: pushes to `main`,
 * tags and runs on demand (`gh workflow run ci.yml --ref <branch>` for a branch whose change is
 * macOS-specific), where a lost job is run again by `CI_RETRY_WORKFLOW`. Those runs now use a paid
 * runner (`CI_MACOS_HOSTS`), which is one more reason to keep pull requests off macOS: they cost
 * nothing, and their code never runs on that host. Linux is in every plan.
 */
export const CI_ON_PULL_REQUESTS: Readonly<Record<CiPlatform, boolean>> = { linux: true, macos: false, windows: true };

export const CI_PULL_REQUEST_EVENT = 'pull_request';

/** Only this push ref can narrow its plan by changed paths. Tags always run every platform. */
export function isMainPush(event: string, ref?: string): boolean {
  return event === 'push' && ref === 'refs/heads/main';
}

/** The event of a run on demand (`gh workflow run ci.yml --ref <branch>`): the only one with a scope. */
export const CI_DISPATCH_EVENT = 'workflow_dispatch';

/**
 * The `scope` input on demand selects every platform (`all`) or Linux jobs only (`linux`).
 *
 * `linux` is enough to fetch screenshot baselines (specs/visual-baseline.feature.md), which only
 * the Linux e2e jobs make, and it leaves the macOS runners to the runs that need them: one full
 * run asks for as many as GitHub starts at once (`CI_MACOS_AT_ONCE`), so a second run waits for them.
 */
export const CI_SCOPES = ['all', 'linux'] as const;
export type CiScope = (typeof CI_SCOPES)[number];

/** The scope of a run on demand that names none, and of every other event. */
export const CI_DEFAULT_SCOPE: CiScope = 'all';

/** The variable `preflight` passes the `scope` input in (empty for every other event). */
export const CI_SCOPE_ENV = 'CI_SCOPE';

export function isCiScope(value: string): value is CiScope {
  return (CI_SCOPES as readonly string[]).includes(value);
}

/** Website files, documentation assets and Markdown at any depth, including package READMEs. */
function isWebsiteOrDocumentation(file: string): boolean {
  return file.startsWith('website/') || file.startsWith('docs/') || /\.md$/i.test(file);
}

/** Pull requests also skip platform jobs for security rules, baselines and the license. */
export function isLinuxOnlyPath(file: string): boolean {
  return isWebsiteOrDocumentation(file) || file.startsWith('semgrep/') || file.startsWith('security/') || file === 'LICENSE';
}

/** One `unit` job (a `matrix.include` entry). */
export interface CiUnitJob {
  /** Unique; also names the job's artifacts. */
  readonly id: string;
  /** The job is shown as `Unit · <name>`. */
  readonly name: string;
  readonly os: string;
  /**
   * `all`: every workspace (`turbo run test`); `packages`: every workspace but `@app/desktop`;
   * `desktop`: `@app/desktop`'s shard `shard`.
   */
  readonly scope: 'all' | 'packages' | 'desktop';
  /** `<i>/<n>` for `desktop`, otherwise empty. */
  readonly shard: string;
}

/** One `e2e` job (a `matrix.include` entry). */
export interface CiE2eJob {
  /** Unique; the Playwright report artifact is `playwright-report-<id>`. */
  readonly id: string;
  /** The job is shown as `E2E · <name>`. */
  readonly name: string;
  readonly os: string;
  /** `<i>/<n>`. */
  readonly shard: string;
  /** `false`: a failed suite is reported as a warning on the run and does not fail its job. */
  readonly gating: boolean;
}

export interface CiPlan {
  /** Whether the run goes beyond Linux's checks: Windows's jobs and the Linux and Windows package jobs run. */
  readonly platforms: boolean;
  /** Whether macOS's jobs run too: `platforms` is on and the run is not a pull request (`CI_ON_PULL_REQUESTS`). */
  readonly macos: boolean;
  /** The runner of macOS's jobs (`CI_MACOS_HOSTS`), whether or not the plan has any. */
  readonly macosRunner: string;
  readonly unit: readonly CiUnitJob[];
  readonly e2e: readonly CiE2eJob[];
}

/**
 * `changed` holds repository-relative paths for a pull request or the whole push to main.
 * An empty push diff also covers an unavailable base, so keep full coverage in that case.
 * Only a manual run honors `scope`. Tests can override `e2eGating` to simulate a platform off.
 * `macosHost` is who runs macOS's jobs (`CI_DEFAULT_MACOS_HOST` when left out).
 */
export function planCi(input: {
  readonly event: string;
  readonly ref?: string | undefined;
  readonly changed: readonly string[];
  readonly scope?: CiScope;
  readonly macosHost?: CiMacosHost;
  readonly e2eGating?: Readonly<Record<CiPlatform, boolean>>;
}): CiPlan {
  const pullRequest = input.event === CI_PULL_REQUEST_EVENT;
  const linuxOnDemand = input.event === CI_DISPATCH_EVENT && (input.scope ?? CI_DEFAULT_SCOPE) === 'linux';
  const linuxOnly = linuxOnDemand ||
    (pullRequest && input.changed.every(isLinuxOnlyPath)) ||
    (isMainPush(input.event, input.ref) && input.changed.length > 0 && input.changed.every(isWebsiteOrDocumentation));
  const platforms = !linuxOnly;
  const macosRunner = CI_MACOS_HOSTS[input.macosHost ?? CI_DEFAULT_MACOS_HOST];
  const unit: CiUnitJob[] = [];
  const e2e: CiE2eJob[] = [];
  const runs = (platform: CiPlatform): boolean => platform === 'linux' || (platforms && (!pullRequest || CI_ON_PULL_REQUESTS[platform]));
  for (const platform of CI_PLATFORMS) {
    if (!runs(platform)) continue;
    const os = platform === 'macos' ? macosRunner : CI_RUNNERS[platform];
    const label = CI_PLATFORM_LABELS[platform];
    const desktopShards = CI_UNIT_DESKTOP_SHARDS[platform];
    if (desktopShards === 0) {
      unit.push({ id: platform, name: label, os, scope: 'all', shard: '' });
    } else {
      unit.push({ id: `${platform}-packages`, name: `${label} · packages`, os, scope: 'packages', shard: '' });
      for (let i = 1; i <= desktopShards; i += 1) {
        unit.push({ id: `${platform}-desktop-${i}`, name: `${label} · desktop ${i}/${desktopShards}`, os, scope: 'desktop', shard: `${i}/${desktopShards}` });
      }
    }
    const gating = (input.e2eGating ?? CI_E2E_GATING)[platform];
    if (pullRequest && !gating) continue;
    const e2eShards = CI_E2E_SHARDS[platform];
    for (let i = 1; i <= e2eShards; i += 1) {
      e2e.push({ id: `${platform}-${i}`, name: `${label} ${i}/${e2eShards}`, os, shard: `${i}/${e2eShards}`, gating });
    }
  }
  return { platforms, macos: runs('macos'), macosRunner, unit, e2e };
}

/**
 * Set to `1` for the desktop unit tests on Linux, where the workflow installs bubblewrap and allows
 * unprivileged user namespaces first: the MCP containment suite (`mcp-manager.test.ts`), which
 * skips itself on a machine whose bubblewrap cannot make a sandbox, then fails instead.
 */
export const CI_REQUIRE_BUBBLEWRAP_ENV = 'FROST_REQUIRE_BUBBLEWRAP';

/**
 * Set to `1` for the desktop unit tests on Linux when `scripts/fetch-intent-model.mjs` put the
 * pinned model files in place first: the real-model intent suite (`intent-model.test.ts`), which
 * skips itself where the files are not cached, then fails instead. Left empty when the model's
 * host could not be reached, so that host's bad day fails no run.
 */
export const CI_REQUIRE_INTENT_MODEL_ENV = 'FROST_REQUIRE_INTENT_MODEL';

/** The jobs `ci-passed` waits for that run in every plan. */
export const CI_ALWAYS_JOBS = ['preflight', 'lint', 'security', 'unit', 'e2e'] as const;

/**
 * The jobs `ci-passed` waits for that run only when the plan's `platforms` is on, and for
 * `CI_MACOS_JOBS` only when its `macos` is on too.
 */
export const CI_PLATFORM_JOBS = ['package-linux', 'package-macos', 'package-windows'] as const;

/** The platform jobs that run on macOS, and so follow the plan's `macos`. */
export const CI_MACOS_JOBS = ['package-macos'] as const satisfies readonly (typeof CI_PLATFORM_JOBS)[number][];

/**
 * The platform jobs that also wait for `unit`, so that they take the macOS runner its unit job
 * frees instead of a fourth one (what matters on GitHub's runners, `CI_MACOS_AT_ONCE`). The macOS
 * e2e shards run longer than both together.
 */
export const CI_AFTER_UNIT_JOBS = ['package-macos'] as const satisfies readonly (typeof CI_PLATFORM_JOBS)[number][];

/** The job every other job's result is folded into: the one check to require on `main`. */
export const CI_VERDICT_JOB = 'ci-passed';

// The only job that uses the protected macos-release environment, after a green CI verdict.
export const CI_MAC_SIGN_JOB = 'sign-macos';
export const CI_MAC_SIGN_ENVIRONMENT = 'macos-release';
export const CI_MAC_SIGN_SECRETS = [
  'MAC_CERTIFICATE_P12_BASE64', 'MAC_CERTIFICATE_PASSWORD', 'APPLE_SIGNING_IDENTITY',
  'APPLE_ID', 'APPLE_TEAM_ID', 'APPLE_APP_SPECIFIC_PASSWORD',
] as const;

/** The job that creates a draft GitHub Release after macOS signing succeeds on a `v*` tag push. */
export const CI_RELEASE_JOB = 'release';

/** Verified platform package artifacts downloaded by `release` (same names as the package jobs' uploads). */
export const CI_RELEASE_ARTIFACTS = ['frost-linux-x64', 'frost-macos-arm64-signed', 'frost-windows-x64'] as const;

/** Checksum manifest generated alongside the verified platform artifacts in every draft release. */
export const CI_RELEASE_CHECKSUMS_FILE = 'SHA256SUMS.txt';

/** Tag prefix that triggers the draft release job (`v<version>`). */
export const CI_RELEASE_TAG_PREFIX = 'v';

/** Strips `CI_RELEASE_TAG_PREFIX` from a tag (`v0.1.0-alpha.1` → `0.1.0-alpha.1`), or returns `null`. */
export function releaseVersionOfTag(tag: string): string | null {
  if (!tag.startsWith(CI_RELEASE_TAG_PREFIX)) return null;
  const version = tag.slice(CI_RELEASE_TAG_PREFIX.length);
  return /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version) ? version : null;
}

/** Whether a SemVer string carries a pre-release identifier (marks the GitHub Release as pre-release). */
export function isPrereleaseVersion(version: string): boolean {
  return version.split('+')[0]!.includes('-');
}

/** Formats the Markdown body of a draft GitHub Release from a bundled release-notes entry and SHA-256 lines. */
export function formatReleaseNotes(input: {
  readonly version: string;
  readonly title: string;
  readonly items: readonly (string | { readonly lead: string; readonly text: string })[];
  readonly checksums: readonly { readonly file: string; readonly sha256: string }[];
}): string {
  const lines = [
    `## ${input.title}`,
    '',
    ...input.items.map((item) => typeof item === 'string' ? `- ${item}` : `- ${item.lead} ${item.text}`),
    '',
    '### Installation note',
    '',
    'The macOS app is signed with Developer ID and notarized by Apple. Windows and Linux builds are unsigned.',
    '',
    'On Windows, use the file ending in `-setup.exe` to install frost. The `.nupkg` file is for the updater.',
    '',
    'Open **Help → About frost** to check for updates or change your update preferences.',
    '',
    `### Checksums (\`${CI_RELEASE_CHECKSUMS_FILE}\`)`,
    '',
    '```text',
    ...input.checksums.map((entry) => `${entry.sha256}  ${entry.file}`),
    '```',
    '',
  ];
  return lines.join('\n');
}

/** The verdict job's name: the check to require on `main`. */
export const CI_VERDICT_NAME = 'CI passed';

/**
 * The verdict job's name in a run on demand with the `linux` scope. It is another name on purpose:
 * a check called `CI_VERDICT_NAME` that only the Linux jobs earned would satisfy the required
 * check for that commit.
 */
export const CI_LINUX_VERDICT_NAME = 'CI passed (Linux only)';

/**
 * Whether the run passed: every `CI_ALWAYS_JOBS` job succeeded, and every `CI_PLATFORM_JOBS` job
 * succeeded when the plan has it and was skipped when it does not. The plan has a platform job
 * when its `platforms` is on, and a `CI_MACOS_JOBS` one when its `macos` is on too. A job missing
 * from `needs` is a problem (so removing one from the workflow's `needs:` fails the run), as is any
 * other job in `needs` that did not succeed. `platforms` and `macos` are `preflight`'s outputs:
 * `'true'` or `'false'`; anything else (a failed preflight leaves them empty) is a problem, and so
 * is `macos` on with `platforms` off, which no plan has.
 */
export function ciVerdict(input: {
  readonly needs: Readonly<Record<string, { readonly result?: unknown } | undefined>>;
  readonly platforms: string;
  readonly macos: string;
}): {
  readonly ok: boolean;
  readonly problems: readonly string[];
} {
  const problems: string[] = [];
  const result = (job: string): string => {
    const value = Object.hasOwn(input.needs, job) ? input.needs[job]?.result : undefined;
    return typeof value === 'string' ? value : 'missing';
  };
  if (input.platforms !== 'true' && input.platforms !== 'false') problems.push(`the plan has no platforms answer (${JSON.stringify(input.platforms)})`);
  for (const job of CI_ALWAYS_JOBS) {
    if (result(job) !== 'success') problems.push(`${job}: ${result(job)}`);
  }
  if (input.macos !== 'true' && input.macos !== 'false') problems.push(`the plan has no macos answer (${JSON.stringify(input.macos)})`);
  if (input.macos === 'true' && input.platforms === 'false') problems.push('the plan has macos on with platforms off');
  const macosJobs: readonly string[] = CI_MACOS_JOBS;
  for (const job of CI_PLATFORM_JOBS) {
    const off = input.platforms === 'false' || (macosJobs.includes(job) && input.macos === 'false');
    const expected = off ? 'skipped' : 'success';
    if (result(job) !== expected) problems.push(`${job}: ${result(job)} (the plan expects ${expected})`);
  }
  const known: readonly string[] = [...CI_ALWAYS_JOBS, ...CI_PLATFORM_JOBS];
  for (const job of Object.keys(input.needs)) {
    if (!known.includes(job) && result(job) !== 'success') problems.push(`${job}: ${result(job)}`);
  }
  return { ok: problems.length === 0, problems };
}

/** The workflow that runs a CI run's lost jobs again (`.github/workflows/ci-retry.yml`, `scripts/ci-retry.mjs`). */
export const CI_RETRY_WORKFLOW = 'ci-retry.yml';

/**
 * Whether a newer run of the same pull request exists: one of `runs` (the workflow's runs for that
 * event and branch) with a higher run number from the same head repository. Only a pull request's
 * runs supersede each other (the workflow cancels the one in progress); a run on `main`, on a tag or
 * on demand completes whatever comes after it.
 */
export function ciRunSuperseded(
  run: { readonly event: string; readonly number: number; readonly headRepository: number | null },
  runs: readonly { readonly number: number; readonly headRepository: number | null }[],
): boolean {
  if (run.event !== CI_PULL_REQUEST_EVENT) return false;
  return runs.some((other) => other.number > run.number && other.headRepository === run.headRepository);
}

/** The most attempts a CI run gets: the first and up to three made by `CI_RETRY_WORKFLOW`. */
export const CI_RETRY_MAX_ATTEMPTS = 4;

/** One job of a run's attempt, as GitHub's API lists it. `steps`: how many it holds (none for a job that never started). */
export interface CiRetryJob {
  readonly name: string;
  readonly conclusion: string | null;
  readonly steps: number;
}

/**
 * Whether to run a finished CI attempt's failed jobs again: only when the run failed, has attempts
 * left, and every job that did not succeed is a lost one: cancelled without a single step, which is
 * how GitHub ends a job no runner took ("The job was not acquired by Runner of type hosted"). The
 * verdict job is left out: it fails because of the others. A job that ran and failed, or was
 * cancelled part-way, is never run again: a real failure stays red.
 *
 * `stale`: the run is no longer at this attempt, finished and failed (the retry came late, or was
 * replayed). GitHub re-runs a run, not an attempt, so a late retry would re-run whatever the latest
 * attempt left.
 *
 * `superseded`: a newer run of the same pull request exists. A re-run of the older one joins the
 * pull request's concurrency group and would cancel the newer run, so it is left alone.
 */
export function ciRetry(input: { readonly conclusion: string; readonly attempt: number; readonly jobs: readonly CiRetryJob[]; readonly stale?: boolean; readonly superseded?: boolean }): {
  readonly retry: boolean;
  readonly lost: readonly string[];
  readonly reason: string;
} {
  const verdicts: readonly string[] = [CI_VERDICT_NAME, CI_LINUX_VERDICT_NAME];
  const unfinished = input.jobs.filter((job) => !verdicts.includes(job.name) && job.conclusion !== 'success' && job.conclusion !== 'skipped');
  const isLost = (job: CiRetryJob) => job.conclusion === 'cancelled' && job.steps === 0;
  const lost = unfinished.filter(isLost).map((job) => job.name);
  const no = (reason: string) => ({ retry: false, lost, reason });
  if (input.conclusion !== 'failure') return no(`the run ended as ${JSON.stringify(input.conclusion)}, not as a failure`);
  if (!Number.isInteger(input.attempt) || input.attempt < 1) return no(`the attempt is not a number (${JSON.stringify(input.attempt)})`);
  if (lost.length === 0) return no('no job was lost for want of a runner');
  const real = unfinished.filter((job) => !isLost(job)).map((job) => job.name);
  if (real.length > 0) return no(`these jobs ran and did not pass: ${real.join(', ')}`);
  if (input.attempt >= CI_RETRY_MAX_ATTEMPTS) return no(`attempt ${input.attempt} is the last of ${CI_RETRY_MAX_ATTEMPTS}`);
  if (input.stale) return no('the run has moved on from this attempt');
  if (input.superseded) return no('a newer run of the same pull request exists');
  return { retry: true, lost, reason: `${lost.length} job(s) never got a runner` };
}
