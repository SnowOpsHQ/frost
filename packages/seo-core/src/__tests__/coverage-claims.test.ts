import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { SeoRuleId } from '@app/specs/seo-rules.spec';
import { auditCoverage, ruleRead } from '../coverage';
import { aiReadinessOf, RULES, runAudit } from '../index';
import { ruleApplies } from '../rules/applies';
import type { PageSnapshot } from '../types';
import { CASES, cutsOf, seen, type Case } from './coverage-claims-cases';

// Acceptance: specs/seo-rules.feature.md (What was read, coverage-every-claim-on-every-cut).

/** Rules about what was not read: they find something only because of the cut. */
const OF_THE_CUT: ReadonlySet<SeoRuleId> = new Set(['schema-over-limit', 'robots-txt-unreachable']);

interface Standing {
  readonly score: number;
  readonly passed: number;
  readonly found: readonly string[];
  /** Each AI check's status, in order. */
  readonly ai: string;
  readonly aiScore: number | null;
}
/** What the audit said of each case before it knew what was read (recorded with the code of `main` at 1cd7bd6e). */
const BEFORE = JSON.parse(readFileSync(new URL('./coverage-claims.main.json', import.meta.url), 'utf8')) as Readonly<Record<string, Standing>>;
/** The cases that hold something unread themselves: what no longer passes there. Every other case is read whole. */
const UNREAD: Readonly<Record<string, Partial<Standing>>> = {
  // No response: a Link header might have named alternates, an X-Robots-Tag kept it out of search.
  'over http without security headers to miss': { passed: 87, ai: 'not-checked pass pass not-checked pass info not-checked', aiScore: null },
  // A JSON-LD block cut at its limit: neither what it lacks nor whether the server sent the same is known.
  'schema-over-limit': { passed: 97, ai: 'pass pass not-checked not-checked pass info not-checked', aiScore: null },
  // Crawlers may be kept out by a robots.txt that could not be read.
  'robots-txt-unreachable': { ai: 'not-checked not-checked pass not-checked not-checked not-checked not-checked' },
};

function claims(page: PageSnapshot) {
  const audit = runAudit(page);
  const found = new Set(audit.findings.map((finding) => finding.ruleId));
  const coverage = auditCoverage(audit);
  const passed = new Set(RULES.filter((rule) => !found.has(rule.id) && ruleApplies(rule.id, page) && ruleRead(rule.id, coverage)).map((rule) => rule.id));
  expect(audit.passed).toBe(passed.size);
  const { checks, score } = aiReadinessOf(audit, null);
  return { found, passed, score: audit.score, ai: checks, aiScore: score };
}

/** How much of a problem an AI check's answer says there is. */
const WORSE = { 'not-checked': 0, info: 0, pass: 0, warn: 1, fail: 2 } as const;

/** What is wrong with the claims made of each cut of `page`. */
function wrong({ page, problem }: Case): string[] {
  const full = claims(page);
  const said: string[] = [];
  for (const cut of cutsOf(page)) {
    const now = claims(cut.page);
    const truth = cut.truth ? claims(cut.truth) : full;
    for (const id of now.found) if (!full.found.has(id) && !truth.found.has(id) && !OF_THE_CUT.has(id)) said.push(`${cut.name}: reports ${id}`);
    for (const id of now.passed) if (!full.passed.has(id)) said.push(`${cut.name}: passes ${id}`);
    if (problem && seen(problem.evidence, page, cut.page) && !now.found.has(problem.rule)) said.push(`${cut.name}: hides ${problem.rule}`);
    now.ai.forEach((check, i) => {
      const whole = full.ai[i]!;
      if (check.status === 'pass' && whole.status !== 'pass') said.push(`${cut.name}: AI ${check.id} passes`);
      if (WORSE[check.status] > Math.max(WORSE[whole.status], WORSE[truth.ai[i]!.status])) said.push(`${cut.name}: AI ${check.id} says ${check.status}, not ${whole.status}`);
    });
  }
  return said;
}

// Hundreds of audits a case: seconds on a busy machine.
describe('coverage-every-claim-on-every-cut', { timeout: 60_000 }, () => {
  test.each(CASES.map((one) => [one.name, one] as const))('%s', (_name, one) => {
    if (one.problem) expect([...claims(one.page).found]).toContain(one.problem.rule);
    expect(wrong(one)).toEqual([]);
  });

  test('a page read whole stands as it did', () => {
    const now = CASES.map(({ name, page }): [string, Standing] => {
      const { found, passed, score, ai, aiScore } = claims(page);
      return [name, { score, passed: passed.size, found: [...found], ai: ai.map((check) => check.status).join(' '), aiScore: aiScore.score }];
    });
    expect(Object.fromEntries(now)).toEqual(Object.fromEntries(Object.entries(BEFORE).map(([name, before]) => [name, { ...before, ...UNREAD[name] }])));
  });
});
