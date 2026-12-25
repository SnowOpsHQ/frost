#!/usr/bin/env node
// Runs a finished CI attempt's lost jobs again (specs/ci-pipeline.spec.ts `ciRetry`; acceptance:
// specs/ci-pipeline.feature.md, Lost jobs), run by .github/workflows/ci-retry.yml:
//
//   node scripts/ci-retry.mjs            (re-runs the failed jobs when `ciRetry` says so)
//   node scripts/ci-retry.mjs --dry-run  (prints the decision only)
//
// Reads GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT and RUN_CONCLUSION, and GITHUB_TOKEN for GitHub's
// API (needed to re-run; a dry run of a public repository works without). It lists the attempt's
// jobs, prints the decision and, unless it is a dry run, asks GitHub to re-run the failed jobs. A
// pull request's run that a newer run has superseded is left alone (`ciRunSuperseded`).
//
// The spec is erasable TypeScript with no imports, loaded with Node's built-in type stripping
// (Node >= 22.18).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { ciRetry, ciRunSuperseded } = await import('../specs/ci-pipeline.spec.ts');

const API = 'https://api.github.com';
const USAGE = 'usage: node scripts/ci-retry.mjs [--dry-run]';

/**
 * @param {readonly string[]} argv
 * @param {{
 *   env: Readonly<Record<string, string | undefined>>,
 *   fetch?: typeof fetch,
 *   stdout?: (line: string) => void,
 *   stderr?: (line: string) => void,
 * }} options
 * @returns {Promise<number>} the exit code
 */
export async function main(argv, options) {
  const env = options.env;
  const request = options.fetch ?? fetch;
  const stdout = options.stdout ?? ((line) => console.log(line));
  const stderr = options.stderr ?? ((line) => console.error(line));
  if (argv.length > 1 || (argv.length === 1 && argv[0] !== '--dry-run')) {
    stderr(USAGE);
    return 2;
  }
  const dryRun = argv[0] === '--dry-run';
  const repository = env['GITHUB_REPOSITORY'] ?? '';
  const run = env['RUN_ID'] ?? '';
  const attempt = env['RUN_ATTEMPT'] ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^\d+$/.test(run) || !/^\d+$/.test(attempt)) {
    stderr('ci-retry: GITHUB_REPOSITORY, RUN_ID and RUN_ATTEMPT must name a run attempt');
    return 1;
  }
  const token = env['GITHUB_TOKEN'];
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) };

  /** Whether the run has moved on from this attempt (`stale`) or a newer run of the same pull request exists; `null` when GitHub could not say. */
  async function runNow() {
    const own = await request(`${API}/repos/${repository}/actions/runs/${run}`, { headers });
    if (!own.ok) {
      stderr(`ci-retry: reading the run failed (HTTP ${own.status})`);
      return null;
    }
    const info = await own.json();
    const event = String(info?.event ?? '');
    const branch = String(info?.head_branch ?? '');
    if (!/^\d+$/.test(String(info?.workflow_id ?? '')) || !Number.isInteger(info?.run_number)) {
      stderr('ci-retry: the run has no workflow or number');
      return null;
    }
    const stale = info.run_attempt !== Number(attempt) || info.status !== 'completed' || info.conclusion !== 'failure';
    // Only a pull request's runs supersede each other.
    if (stale || event !== 'pull_request') return { stale, superseded: false };
    const query = new URLSearchParams({ event, branch, per_page: '100' });
    const others = await request(`${API}/repos/${repository}/actions/workflows/${info.workflow_id}/runs?${query}`, { headers });
    if (!others.ok) {
      stderr(`ci-retry: listing the workflow's runs failed (HTTP ${others.status})`);
      return null;
    }
    const list = (await others.json())?.workflow_runs;
    const repositoryOf = (entry) => (Number.isInteger(entry?.head_repository?.id) ? entry.head_repository.id : null);
    const superseded = ciRunSuperseded(
      { event, number: info.run_number, headRepository: repositoryOf(info) },
      (Array.isArray(list) ? list : []).filter((entry) => entry?.head_branch === branch).map((entry) => ({ number: Number(entry?.run_number), headRepository: repositoryOf(entry) })),
    );
    return { stale, superseded };
  }

  const jobs = [];
  for (let page = 1; ; page += 1) {
    const response = await request(`${API}/repos/${repository}/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100&page=${page}`, { headers });
    if (!response.ok) {
      stderr(`ci-retry: listing the jobs failed (HTTP ${response.status})`);
      return 1;
    }
    const body = await response.json();
    const list = Array.isArray(body?.jobs) ? body.jobs : [];
    for (const job of list) jobs.push({ name: String(job?.name ?? ''), conclusion: typeof job?.conclusion === 'string' ? job.conclusion : null, steps: Array.isArray(job?.steps) ? job.steps.length : 0 });
    if (list.length < 100) break;
  }

  const input = { conclusion: env['RUN_CONCLUSION'] ?? '', attempt: Number(attempt), jobs };
  let decision = ciRetry(input);
  if (decision.retry) {
    // Asked only now, right before the re-run: the run may have been re-run already, and a newer run
    // of the pull request may have started.
    const now = await runNow();
    if (now === null) return 1;
    decision = ciRetry({ ...input, ...now });
  }
  for (const name of decision.lost) stdout(`lost: ${name}`);
  stdout(`${decision.retry ? 'Retry' : 'No retry'}: ${decision.reason}.`);
  if (!decision.retry || dryRun) return 0;

  const response = await request(`${API}/repos/${repository}/actions/runs/${run}/rerun-failed-jobs`, { method: 'POST', headers });
  if (!response.ok) {
    stderr(`ci-retry: the re-run was refused (HTTP ${response.status})`);
    return 1;
  }
  stdout(`Asked GitHub to re-run the failed jobs of run ${run}.`);
  return 0;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), { env: process.env });
}
