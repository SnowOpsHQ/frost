import type { DatabaseSync } from 'node:sqlite';
import { AUDIT_SUMMARY_MIGRATION_ID } from '@app/specs/audit-summary.spec';
import { MIGRATIONS_TABLE } from '@app/specs/browser-session-db.spec';
import { AGENT_GRANTS_MIGRATIONS } from './agent-grants-migrations';
import { AGENT_CHATS_MIGRATIONS } from './agent-chats-migrations';
import { AGENT_SKILLS_MIGRATIONS } from './agent-skills-migrations';
import { AGENT_MCP_MIGRATIONS } from './agent-mcp-migrations';
import { CAPTURES_BY_SEARCH_INDEX_MIGRATIONS, CHANGE_INTEL_MIGRATIONS, PROJECT_PAGES_URL_INDEX_MIGRATIONS } from './change-intel/migrations';
import { AGENT_SKILL_PREFS_MIGRATIONS } from './agent-skill-prefs-migrations';
import { AI_CHECKS_MIGRATIONS } from './ai-checks-migrations';
import { WORKSPACE_MIGRATIONS } from './change-intel/workspace-migrations';
import { PHASE11_MIGRATIONS } from './phase11-migrations';
import { SITE_CRAWL_MIGRATIONS, SITE_CRAWL_PACING_MIGRATIONS } from './site-crawl/migrations';
import { AI_ANSWERS_MIGRATIONS } from './ai-answers-migrations';
import { DATA_USAGE_MIGRATIONS } from './data-usage-migrations';
import { LOCATION_PROFILES_MIGRATIONS } from './location-profiles-migrations';
import { SERP_API_READINGS_MIGRATIONS } from './change-intel/serp-api-migrations';

// Forward-only migrations (spec `browser-session-db.feature.md`, Migrations). Each one is a
// numbered SQL string compiled into the main bundle: nothing is read from disk at runtime. Append
// new migrations; never edit or remove an applied one.

export interface Migration {
  /** Strictly increasing, zero-padded (`0001_…`), so string order is numeric order. */
  readonly id: string;
  readonly sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    id: '0001_browser_session',
    sql: `
      CREATE TABLE browser_tabs (
        position INTEGER PRIMARY KEY NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE recent_visits (
        url TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        visit_count INTEGER NOT NULL DEFAULT 1,
        last_visit_at INTEGER NOT NULL
      );
      CREATE INDEX recent_visits_last_visit_at ON recent_visits (last_visit_at);
      CREATE TABLE site_permissions (
        origin TEXT NOT NULL,
        top_level_origin TEXT NOT NULL,
        permission TEXT NOT NULL,
        decision TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (origin, top_level_origin, permission)
      );
    `,
  },
  {
    // Only Blocks persist (`PERSISTED_DECISIONS`): an Allow is for the app session it was given in.
    // Drops what earlier builds stored besides Blocks.
    id: '0002_block_only_permissions',
    sql: `DELETE FROM site_permissions WHERE decision <> 'block';`,
  },
  {
    // Render profiles pinned to a site (Phase 2.5 Task 1).
    id: '0003_render_profile_pins',
    sql: `
      CREATE TABLE render_profile_pins (
        origin TEXT PRIMARY KEY NOT NULL,
        profile TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX render_profile_pins_updated_at ON render_profile_pins (updated_at);
    `,
  },
  {
    // The Content panel's notes (Phase 2.5 Task 3, `seo-content.spec.ts`, `CONTENT_TABLES`):
    // target queries and snippet drafts per page URL (`content-schema.ts`). `IF NOT EXISTS`: a dev
    // profile from before the Phase 2.5 merge has them already, recorded as `0003_seo_content_notes`.
    id: '0004_seo_content_notes',
    sql: `
      CREATE TABLE IF NOT EXISTS seo_target_queries (
        url TEXT PRIMARY KEY NOT NULL,
        query TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS seo_snippet_variants (
        url TEXT NOT NULL,
        slot INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (url, slot)
      );
    `,
  },
  {
    // Local preferences by key (Phase 2.5 Task 6, `browser-polish.spec.ts`): the search engine choice.
    id: '0005_app_settings',
    sql: `
      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  ...AGENT_GRANTS_MIGRATIONS,
  ...AGENT_CHATS_MIGRATIONS,
  ...AGENT_SKILLS_MIGRATIONS,
  ...AGENT_MCP_MIGRATIONS,
  ...CHANGE_INTEL_MIGRATIONS,
  ...AGENT_SKILL_PREFS_MIGRATIONS,
  ...AI_CHECKS_MIGRATIONS,
  ...WORKSPACE_MIGRATIONS,
  ...PHASE11_MIGRATIONS,
  ...SITE_CRAWL_MIGRATIONS,
  ...AI_ANSWERS_MIGRATIONS,
  ...DATA_USAGE_MIGRATIONS,
  ...LOCATION_PROFILES_MIGRATIONS,
  ...SERP_API_READINGS_MIGRATIONS,
  ...SITE_CRAWL_PACING_MIGRATIONS,
  ...PROJECT_PAGES_URL_INDEX_MIGRATIONS,
  {
    // The page's audit summary beside its visit (`audit-summary.feature.md`): counts and a time, no
    // page content. In the visit's own row, so whatever deletes the visit deletes it.
    id: AUDIT_SUMMARY_MIGRATION_ID,
    sql: `
      ALTER TABLE recent_visits ADD COLUMN audit_errors INTEGER;
      ALTER TABLE recent_visits ADD COLUMN audit_warnings INTEGER;
      ALTER TABLE recent_visits ADD COLUMN audit_infos INTEGER;
      ALTER TABLE recent_visits ADD COLUMN audited_at INTEGER;
    `,
  },
  ...CAPTURES_BY_SEARCH_INDEX_MIGRATIONS,
];

/**
 * Applies, in order, every migration of `migrations` whose id `MIGRATIONS_TABLE` lacks, each in its
 * own transaction with its id row (a failure rolls that migration back and throws). Ids recorded
 * but unknown here (a newer build's) are left alone. Answers the ids it applied.
 */
export function runMigrations(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS, now: () => number = Date.now): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (id TEXT PRIMARY KEY NOT NULL, applied_at INTEGER NOT NULL)`);
  const recorded = new Set(db.prepare(`SELECT id FROM ${MIGRATIONS_TABLE}`).all().map((row) => String(row['id'])));
  const record = db.prepare(`INSERT INTO ${MIGRATIONS_TABLE} (id, applied_at) VALUES (?, ?)`);
  const applied: string[] = [];
  for (const migration of migrations) {
    if (recorded.has(migration.id)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      record.run(migration.id, now());
      db.exec('COMMIT');
    } catch (error) {
      // SQLite may already have rolled back (disk full, I/O error): a second ROLLBACK would throw and hide `error`.
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
    applied.push(migration.id);
  }
  return applied;
}
