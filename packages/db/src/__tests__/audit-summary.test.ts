// Spec: specs/audit-summary.spec.ts (AUDIT_SUMMARY_MIGRATION_ID, pageAuditSummary), specs/browser-session-db.spec.ts (SESSION_WRITE_BATCH_MS)
// Acceptance: specs/audit-summary.feature.md (Database)
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AUDIT_SUMMARY_MIGRATION_ID, pageAuditSummary, type PageAuditSummary } from '@app/specs/audit-summary.spec';
import { SESSION_WRITE_BATCH_MS } from '@app/specs/browser-session-db.spec';
import { SYNC_TABLES } from '@app/specs/sync.spec';
import { createDrizzle } from '../client';
import { createHistoryRepository, type HistoryRepository } from '../history';
import { MIGRATIONS, runMigrations } from '../migrations';
import { createSessionRepository, type SessionRepository } from '../repository';
import { createSessionWriter } from '../writer';

const PAGE = 'https://a.example/';
const summary = (error: number, warning: number, info: number, at: number): PageAuditSummary => pageAuditSummary({ error, warning, info }, at)!;
const FIRST = summary(1, 2, 3, 500);
const SECOND = summary(0, 1, 0, 900);

let raw: DatabaseSync;
let repo: SessionRepository;
let history: HistoryRepository;

beforeEach(() => {
  raw = new DatabaseSync(':memory:');
  runMigrations(raw);
  const db = createDrizzle(raw);
  repo = createSessionRepository(db);
  history = createHistoryRepository(db);
});

afterEach(() => {
  vi.useRealTimers();
  raw.close();
});

const visit = (url: string, at: number, auditSummary?: PageAuditSummary) => repo.write({ visits: [{ url, visits: 1, lastVisitAt: at, title: '', ...(auditSummary ? { auditSummary } : {}) }] });
const audited = (url: string, auditSummary: PageAuditSummary) => repo.write({ visits: [{ url, visits: 0, lastVisitAt: 0, title: '', auditSummary }] });
/** `url`'s visit as the new-tab page reads it. */
const read = async (url = PAGE) => {
  const { mostVisited, recent } = await history.jumpBackIn();
  return [...mostVisited, ...recent].find((item) => item.url === url);
};

describe('audit summary', () => {
  test('audit-summary-migration', async () => {
    const at = MIGRATIONS.findIndex((migration) => migration.id === AUDIT_SUMMARY_MIGRATION_ID);
    expect(MIGRATIONS.slice(0, at).every((migration) => migration.id < AUDIT_SUMMARY_MIGRATION_ID)).toBe(true);
    const old = new DatabaseSync(':memory:');
    runMigrations(old, MIGRATIONS.slice(0, at));
    old.prepare('INSERT INTO recent_visits (url, title, visit_count, last_visit_at) VALUES (?, ?, ?, ?)').run(PAGE, 'A', 3, 7);
    expect(runMigrations(old, MIGRATIONS.slice(0, at + 1))).toEqual([AUDIT_SUMMARY_MIGRATION_ID]);
    expect(runMigrations(old, MIGRATIONS.slice(0, at + 1))).toEqual([]);
    expect(await createHistoryRepository(createDrizzle(old)).jumpBackIn()).toEqual({ mostVisited: [{ url: PAGE, title: 'A', visitCount: 3, lastVisitAt: 7 }], recent: [] });
    old.close();
  });

  test('audit-summary-round-trip', async () => {
    await visit(PAGE, 10, FIRST);
    expect(await read()).toEqual({ url: PAGE, title: '', visitCount: 1, lastVisitAt: 10, auditSummary: FIRST });
    await audited(PAGE, SECOND);
    expect((await read())?.auditSummary).toEqual(SECOND);
    // Visited again, not audited yet: the last known summary stays.
    await visit(PAGE, 20);
    expect(await read()).toMatchObject({ visitCount: 2, lastVisitAt: 20, auditSummary: SECOND });
    // Visited and audited within one batch.
    await visit(PAGE, 30, FIRST);
    expect(await read()).toMatchObject({ visitCount: 3, auditSummary: FIRST });
    // The History view's rows carry it beside the change count; a page never audited has none.
    await visit('https://b.example/', 5);
    const listed = (await history.list({ query: '', after: null })).visits;
    expect(listed[0]).toEqual({ url: PAGE, title: '', visitCount: 3, lastVisitAt: 30, changeCount: 0, versionCount: 0, auditSummary: FIRST });
    expect(listed[1]).not.toHaveProperty('auditSummary');
    expect((await repo.recentVisits())[0]).toEqual({ url: PAGE, title: '', visitCount: 3, lastVisitAt: 30 });
  });

  test('audit-summary-never-creates-a-visit', async () => {
    await audited(PAGE, FIRST);
    expect(await repo.recentVisits()).toEqual([]);
    await visit(PAGE, 10);
    await audited(PAGE, FIRST);
    expect(await read()).toEqual({ url: PAGE, title: '', visitCount: 1, lastVisitAt: 10, auditSummary: FIRST });
  });

  test('audit-summary-goes-with-the-visit', async () => {
    const ways: Readonly<Record<string, () => Promise<unknown>>> = {
      'one entry': () => repo.deleteVisit(PAGE),
      'all history': () => repo.clearHistory(),
      'a range': () => history.clearSince(5),
      retention: () => history.prune(50, false),
      'Clear Browsing Data': () => repo.clearBrowsingData(),
    };
    for (const [name, forget] of Object.entries(ways)) {
      await visit(PAGE, 10, FIRST);
      expect((await read())?.auditSummary, name).toEqual(FIRST);
      await forget();
      expect(raw.prepare('SELECT count(*) AS n FROM recent_visits').get()!['n'], name).toBe(0);
      await visit(PAGE, 10);
      expect(await read(), name).toEqual({ url: PAGE, title: '', visitCount: 1, lastVisitAt: 10 });
      await repo.clearHistory();
    }
  });

  test('audit-summary-ignores-bad-stored-values', async () => {
    const columns = ['audit_errors', 'audit_warnings', 'audit_infos', 'audited_at'];
    for (const column of columns) {
      for (const bad of ["'many'", '-1', '1.5', 'NULL', "x'00'", '9223372036854775807']) {
        await visit(PAGE, 10, FIRST);
        raw.exec(`UPDATE recent_visits SET ${column} = ${bad}`);
        const found = await read();
        expect(found, `${column} = ${bad}`).toMatchObject({ url: PAGE, lastVisitAt: 10 });
        expect(found, `${column} = ${bad}`).not.toHaveProperty('auditSummary');
      }
    }
    // Nor is a bad one written.
    await visit(PAGE, 10, FIRST);
    await audited(PAGE, { ...FIRST, counts: { error: -1, warning: 0, info: 0 } });
    expect((await read())?.auditSummary).toEqual(FIRST);
  });

  test('audit-summary-writes-coalesce', async () => {
    vi.useFakeTimers();
    const write = vi.fn(repo.write);
    const writer = createSessionWriter({ ...repo, write }, { now: () => 10 });
    writer.recordVisit(PAGE);
    for (let i = 1; i <= 1_000; i++) writer.updateVisitAudit(PAGE, summary(i, 0, 0, i));
    await vi.advanceTimersByTimeAsync(SESSION_WRITE_BATCH_MS);
    expect(write).toHaveBeenCalledExactlyOnceWith({ visits: [{ url: PAGE, visits: 1, lastVisitAt: 10, title: '', auditSummary: summary(1_000, 0, 0, 1_000) }] });
    expect((await read())?.auditSummary).toEqual(summary(1_000, 0, 0, 1_000));
    // Alone in its batch it updates the stored visit.
    writer.updateVisitAudit(PAGE, SECOND);
    await vi.advanceTimersByTimeAsync(SESSION_WRITE_BATCH_MS);
    expect(write).toHaveBeenCalledTimes(2);
    expect(await read()).toMatchObject({ visitCount: 1, lastVisitAt: 10, auditSummary: SECOND });
  });

  test('audit-summary-pending-dropped', async () => {
    vi.useFakeTimers();
    const writer = createSessionWriter(repo, { now: () => 10 });
    for (const forget of [() => writer.deleteVisit(PAGE), () => writer.clearHistory(), () => writer.clearBrowsingData()]) {
      writer.recordVisit(PAGE);
      writer.updateVisitAudit(PAGE, FIRST);
      await forget();
      await writer.flush();
      expect(await repo.recentVisits()).toEqual([]);
    }
  });

  test('audit-summary-older-than-the-visit', async () => {
    vi.useFakeTimers();
    const writer = createSessionWriter(repo, { now: () => 10 });
    // The page is still open after its visit was deleted, and its last audit comes in; then it is visited again.
    await visit(PAGE, 5, FIRST);
    await writer.clearBrowsingData();
    writer.updateVisitAudit(PAGE, FIRST);
    writer.recordVisit(PAGE);
    await writer.flush();
    expect(await read()).toEqual({ url: PAGE, title: '', visitCount: 1, lastVisitAt: 10 });
    // The stored visit takes it, and so does a new one audited since.
    writer.updateVisitAudit(PAGE, FIRST);
    writer.recordVisit(PAGE);
    await writer.flush();
    expect(await read()).toMatchObject({ visitCount: 2, auditSummary: FIRST });
    await writer.clearBrowsingData();
    writer.updateVisitAudit(PAGE, FIRST);
    writer.recordVisit(PAGE);
    writer.updateVisitAudit(PAGE, SECOND);
    await writer.flush();
    expect(await read()).toMatchObject({ visitCount: 1, auditSummary: SECOND });
  });

  test('audit-summary-not-synced', () => {
    expect(SYNC_TABLES.map((table) => table.name as string)).not.toContain('recent_visits');
  });
});
