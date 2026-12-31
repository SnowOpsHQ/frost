# Feature: The CI pipeline

Spec: `specs/ci-pipeline.spec.ts` (runners, shard counts, the plan and the verdict).
Workflow: `.github/workflows/ci.yml`, with the shared install steps in
`.github/actions/setup/action.yml` and the plan's command line in `scripts/ci-plan.mjs`.
Tests: `apps/desktop/src/__tests__/ci-plan.test.ts` (the spec and the script),
`apps/desktop/src/__tests__/ci-workflows.test.ts` (the workflow's shape, its gates and the setup
action) and `apps/desktop/src/__tests__/platform-workflows.test.ts` (the three package jobs). Each
scenario maps to one named test. The security gates themselves are in `ci-gates.feature.md`; what
each package job checks is in `linux-package.feature.md`, `macos-package.feature.md` and
`windows-package.feature.md`.

One workflow run, with two additional jobs on release tags:

```
preflight ─┬─ lint ───────────────────────────────┐
           ├─ security ────────────────────────────┤
           ├─ unit  (a job per platform and shard) ┤
           ├─ e2e   (a job per platform and shard) ┼─ ci-passed ─▶ sign-macos ─▶ release (draft)
           ├─ package-linux ───────────────────────┤
           ├─ package-macos  (after unit) ─────────┤
           └─ package-windows ─────────────────────┘
```

macOS's unit, e2e and package jobs run on Blacksmith's paid Apple Silicon runner (`CI_MACOS_HOSTS`),
or on GitHub's free one when the repository variable `CI_MACOS_HOST` is `github`. Every other job,
`sign-macos` included, runs on GitHub's runners.

`preflight` decides what runs, the jobs after it run side by side, and `ci-passed` succeeds only if
the run did what the plan said. `ci-passed` is the one check to require on `main`. A second
workflow, `ci-retry.yml`, runs a finished run's lost jobs again (Lost jobs, below).

## The workflow (`ci-workflows.test.ts`)
- **Scenario: pipeline-triggers** — the workflow runs for every pull request (no path or branch
  filter), for pushes to `main` and to `v*` tags, and on demand (`workflow_dispatch`, e.g.
  `gh workflow run ci.yml --ref <branch>` for a branch without a pull request). On demand it takes
  one input, `scope`: a choice of `CI_SCOPES` (`all`, `linux`) that defaults to `all`. A superseded
  pull-request run is cancelled; no other run is. Only a new pull-request run cancels: a re-run of an older one waits (it never stops a run already in progress)
  for the group instead. A re-run of a run on `main`, on a tag or on
  demand has a concurrency group of its own, so it never takes the place of a newer run that waits. The top-level token is read-only
  (`contents: read`) — only the tag-gated `release` job elevates its own job permissions to
  `contents: write` — and every `run` step uses bash (Git Bash on Windows). This is the only build workflow. The separate read-only
  engine monitor runs on a schedule (engine-updates.feature.md), and `ci-retry.yml` runs after
  each CI run (Lost jobs, below).
- **Scenario: pipeline-jobs** — the jobs are exactly `preflight`, `lint`, `security`, `unit`, `e2e`,
  `package-linux`, `package-macos`, `package-windows`, `ci-passed`, `sign-macos` and `release`, each with a time
  limit. `preflight` needs nothing; every job in `CI_ALWAYS_JOBS` and `CI_PLATFORM_JOBS` except
  `preflight` needs `preflight` only, so none waits for another, except `CI_AFTER_UNIT_JOBS`
  (`package-macos`), which also needs `unit` and so takes the macOS runner the unit job frees; `ci-passed` needs every job in
  `CI_ALWAYS_JOBS` and `CI_PLATFORM_JOBS` and runs whatever their results (`always()`). Only a
  `v*` tag push that passes `ci-passed` can run `sign-macos`. Only successful signing can run `release`.
- **Scenario: preflight-plans-the-run** — `preflight` compares a pull request's merge commit
  to its first parent at checkout depth 2. On a push to `main`, fetch the history and compare
  the push's `before` commit to the checked-out head so every commit in the push counts.
  Pass NUL-separated paths to `node scripts/ci-plan.mjs plan` with rename detection disabled
  so both sides of a move count. If the push base is unavailable, pass no paths and run
  every platform. Other events pass no paths. The `scope` input goes in `CI_SCOPE_ENV` and the
  repository variable `CI_MACOS_HOST` in `CI_MACOS_HOST_ENV`, the workflow's only use of a variable.
  The job's outputs `platforms`, `macos`, `macos-runner`, `unit` and `e2e` are that step's.
- **Scenario: website-pull-requests** — The lint job checks out the merge commit
  and its parents. On a pull request that changes `website/`, it installs the
  site's locked dependencies and runs its production checks in that directory.
  Only Cloudflare deploys the site (see `specs/website.feature.md`).
- **Scenario: matrices-come-from-the-plan** — `unit` and `e2e` take their whole matrix from
  `preflight`'s `unit` and `e2e` outputs, never stop the other shards when one fails
  (`fail-fast: false`) and run on `matrix.os`. Each package job runs only when `platforms` is
  `'true'`, or `macos` for one that runs on macOS (`CI_MACOS_JOBS`), which runs on `preflight`'s
  `macos-runner`. Every other job names its runner: GitHub's image for its platform (`CI_RUNNERS`),
  so the workflow itself names no other host's runner. No job has `continue-on-error`: a failed job, even one that did not fail the run, would
  mark the commit as failed.
- **Scenario: gates-map-to-steps** — every gate of `ci-gates.feature.md` is a step named
  `Gate: <name>` running the gate's command, in the job the gate names; the workflow has no other
  `Gate:` step.
- **Scenario: unit-job** — `unit` runs, by `matrix.scope`: `all`, `pnpm turbo run test`;
  `packages`, the same without `@app/desktop`; `desktop`, `pnpm --filter @app/desktop test` with
  `--shard` from `matrix.shard`. On Linux, before the desktop suite, it installs bubblewrap if it is
  missing and allows unprivileged user namespaces, and runs the suite with
  `CI_REQUIRE_BUBBLEWRAP_ENV` set to `1`, so the MCP containment suite cannot be skipped there
  (`agent-mcp.feature.md`, `mcp-bubblewrap-required-where-asked`). Also on Linux, before the desktop
  suite, it restores `~/.cache/frost-models` (a cache keyed by the intent spec's hash) and runs
  `node scripts/fetch-intent-model.mjs` (step id `intent`), and sets `CI_REQUIRE_INTENT_MODEL_ENV`
  to `1` when that step's `available` output is `true`, so the real-model intent suite cannot be
  skipped there (`intent-classifier.feature.md`, `intent-real-model-required-where-asked`); when
  the model's host could not be reached, the variable stays empty and the suite skips itself. On Windows, LF line endings are kept
  before checkout (`git config --global core.autocrlf false`): the tests read repository files and
  match on `\n`.
- **Scenario: e2e-job** — `e2e` builds the app (`pnpm --filter @app/desktop build`) and runs
  `pnpm --filter @app/desktop test:e2e` with `--shard` from `matrix.shard`: on Linux under
  `xvfb-run -a -s "-screen 0 1280x1024x24"` after allowing unprivileged user namespaces (the
  Chromium sandbox stays on), elsewhere in the runner's own desktop session. A failed shard uploads
  its Playwright report and test results as `playwright-report-<matrix.id>` (7 days). For a shard
  whose `gating` is off (no platform's is today; `CI_E2E_GATING`), a failed suite does not fail the
  step or the job (`continue-on-error` on that one step): a warning on the run says which shard
  failed, and the report is uploaded all the same.
- **Scenario: e2e-retries-only-in-ci** — `apps/desktop/playwright.config.ts` runs a failed e2e test
  again, up to twice, when `CI` is set, and never otherwise. A test that then passes is flaky: its
  shard stays green, and Playwright's `github` reporter (CI only) puts the failed attempt and a
  summary naming the test on the run. A test that fails all three times fails its shard. The
  screenshot baseline (`visual.e2e.ts`) sets its own retries to 0, and no other suite sets any.
- **Scenario: ci-passed-runs-the-verdict** — `ci-passed` runs `node scripts/ci-plan.mjs verdict`
  with `NEEDS` set to the JSON of the jobs it needs, `PLATFORMS` to `preflight`'s `platforms` and
  `MACOS` to its `macos`.
  The job is named `CI passed` (`CI_VERDICT_NAME`, the check to require), except in a run on demand
  with the `linux` scope, where it is `CI passed (Linux only)` (`CI_LINUX_VERDICT_NAME`): what only
  the Linux jobs earned can never stand in for the required check on that commit. Nothing else in
  the workflow reads the input.
- **Scenario: signed-macos-release** — on a `v*` tag push after green CI, `sign-macos` uses
  the protected `macos-release` environment on macos-15, GitHub's own runner whatever
  `CI_MACOS_HOST` says: the signing secrets go to no other host. Before importing credentials check that
  the tag matches the desktop version and the commit is on main. Only its signing step receives
  the certificate, password and notarization credentials. Install dependencies first. Use a
  temporary Keychain, remove it and the PKCS#12 file on success or failure, then run
  `pnpm verify:mac --release` before uploading the ZIP and DMG as `frost-macos-arm64-signed`.
  Missing credentials or a failed check prevent drafting. Ordinary package jobs remain secret-free.
- **Scenario: release-job** — `release` (`Draft GitHub Release`) runs on `ubuntu-24.04` only when
  `sign-macos` succeeds on a `v*` tag push (`github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')`),
  with its own `permissions: contents: write` (nothing else in the workflow has write permission). It
  checks out with `persist-credentials: false`, sets up Node 24 (no workspace install), downloads each
  verified platform artifact in `CI_RELEASE_ARTIFACTS` (`frost-linux-x64`, `frost-macos-arm64-signed`,
  `frost-windows-x64`), runs `node scripts/release-draft.mjs` to validate the tag against
  `apps/desktop/package.json#version`, stage the exact expected verified platform files, generate
  `CI_RELEASE_CHECKSUMS_FILE` (`SHA256SUMS.txt`), and render the release body from
  `apps/desktop/release-notes.json`, and then creates a **draft** GitHub Release via
  `gh release create --draft --verify-tag` (with `--prerelease` when `isPrereleaseVersion(version)`).
- **Scenario: release-draft-script** — release notes include both plain items and the full sentences
  from What’s New highlights, without their icon names. `scripts/release-draft.mjs` refuses a tag that does not match
  `v<package.json#version>`, refuses a version missing from `apps/desktop/release-notes.json`, refuses
  missing, empty, duplicate or unexpected files in the downloaded artifacts directory, stages the exact
  expected verified platform assets (including the full Squirrel package) plus `SHA256SUMS.txt` into `--stage`, writes the Markdown body to
  `--notes`, and appends `tag`, `version`, `title` and `prerelease` to `GITHUB_OUTPUT`. For a Debian
  prerelease the verified input retains its `~` separator. The staged filename, checksum manifest
  and Markdown use the `.` separator GitHub gives the download, with the package bytes unchanged.
  The draft identifies macOS as Developer ID signed and Apple notarized, Windows and Linux as unsigned.
  It points to Help → About frost for updates and distinguishes the Windows installer from
  the full Squirrel package used by the updater.
- **Scenario: sandbox-stays-on** — nothing in the workflow or the setup action passes
  `--no-sandbox`, and `verify:win` never runs with `--static`.
- **Scenario: actions-are-pinned** — every `uses:` in the workflow and the setup action is either
  the local `./.github/actions/setup` or pinned to a full commit SHA with its version in a comment.
- **Scenario: setup-action** — `.github/actions/setup/action.yml` is a composite action: pnpm at
  the version `package.json#packageManager` pins, Node 24 with pnpm's store cached, Electron's
  download cache for the platform keyed by the Electron version in `pnpm-lock.yaml` (so a lockfile
  change that leaves Electron alone downloads nothing), then `pnpm install --frozen-lockfile`.
  Every job that installs the workspace uses it after checkout. Signing checks the tag first. That Node is also the floor
  the repository states (`package.json#engines`: `>=24`, and the desktop README's prerequisites):
  no older Node is tested, so none is promised. Under Node 22.18, the earlier floor, the telemetry
  unit tests fail: there a promise made inside an `AsyncLocalStorage` run carries own properties,
  which `packages/telemetry` takes for a promise it must not follow.
- **Scenario: workflows-lint-clean** — the root script `lint:workflows` runs actionlint at a pinned
  version with its shellcheck and pyflakes passes off, so the result depends only on the pinned
  package and the workflow files.
- **Scenario: turbo-cache-follows-dependencies** — as in `ci-gates.feature.md`; also, the `test`
  task's inputs include the workflow, the setup action and `scripts/*.mjs`, so a change to any of
  them is never answered from Turbo's cache.

## The intent model (`fetch-intent-model.test.ts`, `scripts/fetch-intent-model.mjs`)
The on-device intent model is never committed (`intent-classifier.spec.ts`, `INTENT_MODEL`: two
files pinned by URL at a fixed revision, size and sha256). The script puts them where the
real-model suite reads them: `FROST_INTENT_MODEL_DIR`, else `~/.cache/frost-models/<model id>`.
- **Scenario: intent-model-fetched** — each file that is missing, or on disk with another size or
  sha256, is downloaded from its pinned URL (redirects followed, with a time limit) and written
  under its pinned name; a file already there and matching is kept and its host is not asked.
- **Scenario: intent-model-mismatch-is-refused** — a download with another sha256, fewer bytes or
  more bytes than pinned (reading stops at the pinned size) is never written, no temporary file is
  left, and the command exits 1 without an `available` output.
- **Scenario: intent-model-unreachable-skips-the-suite** — a host that cannot be reached, or
  answers anything but 200, is not a failure: every file is still tried, a file that did arrive is
  kept, and the command exits 0 with `available=false` and a warning on the run naming the host.
  It asks only for the pinned URLs.
- **Scenario: intent-model-fetch-cli** — `node scripts/fetch-intent-model.mjs` appends
  `available=true` to the file named by `GITHUB_OUTPUT` once every file is in place (nothing is
  appended without `GITHUB_OUTPUT`), uses the named folder or the default one, and answers any
  argument with its usage and exit code 2, asking no host.

## The plan (`ci-plan.test.ts`, `planCi`)
- **Scenario: plan-defaults-to-every-platform** — tag pushes, pushes without a known main ref,
  manual runs with the default scope and other events run all platforms regardless of paths.
- **Scenario: website-and-documentation-only** — for both pull requests and pushes to
  `refs/heads/main`, changes confined to `website/`, `docs/` and Markdown files (`.md` at any
  depth, including feature specs and package READMEs) run only lint, security and the Linux
  unit and e2e jobs. Skip all package jobs. An application, workflow or executable spec change
  in the same diff restores the full plan. A main push without changed paths runs every platform.
- **Scenario: plan-on-demand-scope** — a run on demand (`CI_DISPATCH_EVENT`) with the scope `linux`
  has the plan of a pull request that changes Linux-only paths, whatever the changed files:
  `platforms` off, Linux unit and e2e jobs only. With `all`, or no scope, it is the full plan. The
  scope narrows no other event. One full run asks for every macOS runner GitHub starts at once (`CI_MACOS_AT_ONCE`), so a run
  that needs only Linux (fetching screenshot baselines, `visual-baseline.feature.md`) should not
  take them.
- **Scenario: plan-follows-a-pull-requests-files** — pull requests also treat `semgrep/`,
  `security/` and `LICENSE` as Linux-only. Any other file turns on the full pull-request plan
  (Linux and Windows, `plan-e2e-shards`), including
  lookalikes such as `docs.txt`, `LICENSE.txt` and `website-old/app.js`. An empty pull request
  runs Linux only.
- **Scenario: plan-unit-covers-every-suite-once** — on each platform the unit jobs are either one
  `all` job, or one `packages` job and the desktop shards `1/n` … `n/n` for
  `CI_UNIT_DESKTOP_SHARDS`, each exactly once; every job runs on `CI_RUNNERS`' image for its
  platform, or `CI_MACOS_HOSTS`' for macOS; ids and names are unique.
- **Scenario: plan-e2e-shards** — on each platform the e2e jobs are the shards `1/n` … `n/n` for
  `CI_E2E_SHARDS`, each exactly once, on that platform's image, `gating` as `CI_E2E_GATING` says:
  on for every platform, so a failed shard fails the run. A pull request runs the jobs of the
  platforms in `CI_ON_PULL_REQUESTS`: Linux and Windows, not macOS, whose free runners are too
  scarce to make every pull request wait for them. Its plan has `macos` off and no macOS unit job,
  e2e shard or package job. macOS's jobs run in every other run that covers every platform (pushes
  to `main`, tags, runs on demand), whose plan has `macos` on. A platform whose gating is off (given to `planCi` as `e2eGating`) has no e2e job in a
  pull request's plan and all of them otherwise, each with `gating` off.
- **Scenario: plan-macos-host** — macOS's unit and e2e jobs run on `CI_MACOS_HOSTS`' runner for
  the plan's host: `blacksmith` (`blacksmith-6vcpu-macos-15`, the default) or `github`
  (`macos-15`). The host changes those jobs' runner and the plan's `macosRunner`, and nothing else.
  A plan without macOS jobs (a pull request's, a `linux` scope's) has no job on either runner, so
  no run a pull request triggers uses the paid one (a manual `workflow_dispatch` on its branch does).
- **Scenario: plan-fits-the-macos-limit** — a full plan holds at most `CI_MACOS_AT_ONCE` (three)
  macOS unit and e2e jobs, and `package-macos` is the one job in `CI_AFTER_UNIT_JOBS`. GitHub's
  Free plan, which the organisation is on, allows five macOS jobs at once but starts about three
  without a wait; a job asked for beyond that often waits minutes or is cancelled after 15 with no
  runner. The limit is GitHub's: it keeps a run within what GitHub starts at once when
  `CI_MACOS_HOST` is `github`.

## Lost jobs (`ci-plan.test.ts` `ciRetry`, `ci-workflows.test.ts`)
GitHub sometimes cancels a job because no runner took it ("The job was not acquired by Runner of
type hosted"): none of its steps ran, yet the run is red. Such a job is lost, not failed.
- **Scenario: retry-only-lost-jobs** — `ciRetry` asks for a re-run when every job of the attempt
  that did not succeed, the verdict job aside, was cancelled without a single step. One job that
  ran and failed, timed out or was cancelled part-way means no re-run, lost jobs or not: a real
  failure stays red.
- **Scenario: retry-needs-a-failed-run-with-attempts-left** — only a run that ended as a failure
  is retried (a superseded or stopped run ends as cancelled and is left alone), and only while its
  attempt is below `CI_RETRY_MAX_ATTEMPTS` (four: the first and up to three re-runs).
- **Scenario: retry-leaves-a-run-that-moved-on** — GitHub re-runs a run, not an attempt. A retry
  that comes late (the run is at another attempt, not finished, or no longer failed) asks for
  nothing (`stale`).
- **Scenario: retry-leaves-a-superseded-run** — a pull request's run is not retried once a newer
  run of the same pull request exists (`ciRunSuperseded`: a higher run number for the same event,
  branch and head repository): the re-run would join the pull request's concurrency group and
  cancel the newer run. Runs on `main`, on a tag and on demand are never superseded.
- **Scenario: retry-script** — `node scripts/ci-retry.mjs` lists the jobs of the attempt named by
  `GITHUB_REPOSITORY`, `RUN_ID` and `RUN_ATTEMPT`, prints the lost jobs and the decision, and asks
  GitHub to re-run the failed jobs when `ciRetry` says so, after checking right before that
  that the run is not superseded. `--dry-run` only prints. A refused
  re-run or an environment that names no attempt exits 1, the latter before any request.
- **Scenario: lost-jobs-are-retried** — `ci-retry.yml` runs after every CI run that failed
  (`workflow_run`, so always with the default branch's files), in one job whose token may re-run
  workflows (`actions: write`) and read the repository, with pinned actions and no secret. It
  passes the run's id, attempt and conclusion to the script.

## The verdict (`ci-plan.test.ts`, `ciVerdict`)
- **Scenario: verdict-passes-a-full-run** — with `platforms` and `macos` `'true'` and every job
  `success`, the run passed.
- **Scenario: verdict-passes-a-linux-only-run** — with `platforms` and `macos` `'false'`, the
  `CI_ALWAYS_JOBS` `success` and the `CI_PLATFORM_JOBS` `skipped`, the run passed.
- **Scenario: verdict-passes-a-pull-request-without-macos** — with `platforms` `'true'` and `macos`
  `'false'`, the run passed when the `CI_MACOS_JOBS` are `skipped` and every other job is
  `success`. A `CI_MACOS_JOBS` job that ran is a problem, as is one `skipped` while `macos` is
  `'true'`, another package job `skipped`, a `macos` that is neither `'true'` nor `'false'`, and
  `macos` `'true'` with `platforms` `'false'`.
- **Scenario: verdict-fails-anything-else** — each of these is a problem that names the job: any
  job `failure` or `cancelled`; a `CI_ALWAYS_JOBS` job `skipped`; a package job `skipped` while
  the output it follows (`platforms`, or `macos` for `CI_MACOS_JOBS`) is `'true'`, or `success` while it is `'false'`; a job missing from `needs` (also one
  named like an `Object.prototype` key); a job outside both lists that did not succeed; a `platforms`
  that is neither `'true'` nor `'false'` (a failed `preflight` leaves it empty).

## The command line (`ci-plan.test.ts`, `scripts/ci-plan.mjs`)
- **Scenario: plan-cli-writes-the-outputs** — `plan` prints and appends to `GITHUB_OUTPUT` exactly
  five lines: `platforms=<true|false>`, `macos=<true|false>`, `macos-runner=<runner>`, `unit={"include":[…]}` and `e2e={"include":[…]}`, the
  matrices being `planCi`'s for `GITHUB_EVENT_NAME`, `GITHUB_REF` and the changed files on stdin
  (NUL-separated paths from git, or one per line with LF or CRLF). It appends a Markdown table
  of the planned jobs to `GITHUB_STEP_SUMMARY`. Without those two variables it only prints.
  Only pull requests and pushes to `main` read stdin. The scope is `CI_SCOPE_ENV`'s value.
  An empty or unset scope means `CI_DEFAULT_SCOPE`. The host of macOS's jobs is
  `CI_MACOS_HOST_ENV`'s value; empty or unset means `CI_DEFAULT_MACOS_HOST`.
- **Scenario: plan-cli-refuses-bad-input** — a missing or malformed `GITHUB_EVENT_NAME` exits 1 and
  writes nothing, and so does a `CI_SCOPE_ENV` that is not one of `CI_SCOPES` or a
  `CI_MACOS_HOST_ENV` that is not a host in `CI_MACOS_HOSTS`, whatever the event;
  an unknown command, no command or an extra argument exits 2 with the usage.
- **Scenario: verdict-cli-exit-codes** — `verdict` prints `<job>: <result>` for every job in
  `NEEDS`, then exits 0 with `CI passed.` when `ciVerdict` passes, or 1 with one line per problem.
  `NEEDS` that is missing, not JSON or not an object exits 1.
- **Scenario: cli-runs-under-node** — run as a process by the Node that runs the tests,
  `scripts/ci-plan.mjs plan` loads the spec with Node's own type stripping and prints a plan (the
  workflow runs it before anything is installed).

## Not covered
- **Publishing.** The release job stops at a draft. Maintainers publish verified releases and
  sign the website feeds separately (`engine-updates.feature.md`). A package artifact is
  uploaded once its own job's checks passed, whatever the other jobs did, so use the artifacts of a
  run only when its `ci-passed` job succeeded.
- **Requiring the check.** Branch protection is a repository setting, not a file: nothing here
  makes `ci-passed` required.
- Node 22 (`package.json#engines` allows it) is not run; every job uses Node 24.
