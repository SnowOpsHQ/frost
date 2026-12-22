import { getTableColumns, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { MAX_HISTORY_PAGE, MAX_RETENTION_DAYS, MAX_RETENTION_VERSIONS, RETENTION_MODES, SHA256_HEX_PATTERN, type RetentionMode } from '@app/specs/capture-db.spec';
import { MAX_DATE_TIME } from '@app/specs/date-range.spec';
import type { SessionDatabase } from '../client';
import { noteUrl } from '../content-notes';
import { isUuidv7 } from './ids';

// What a change-intelligence value must look like to be written, and to be read back (spec
// `capture-db.feature.md`, Behaviour). The database is a file in the profile: every value is checked
// both ways, and a row that fails is skipped, never handed to main.

export const isId = isUuidv7;
export const isHash = (value: unknown): value is string => typeof value === 'string' && SHA256_HEX_PATTERN.test(value);
/** Unix milliseconds: a non-negative safe integer. */
export const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
/** Whether a stored time is one that can be shown, ordered or paged by (`isDateTime`): said to SQL, before any `LIMIT`. */
export const dated = (column: SQLWrapper): SQL => sql`(typeof(${column}) = 'integer' AND ${column} BETWEEN 0 AND ${MAX_DATE_TIME})`;
export const isCount = (value: unknown, min = 0): value is number => Number.isSafeInteger(value) && (value as number) >= min;
export const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);

/** Non-empty text of at most `maxBytes` UTF-8 bytes (a string is never shorter in bytes than in UTF-16 units). */
export function isJson(value: unknown, maxBytes: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxBytes && Buffer.byteLength(value, 'utf8') <= maxBytes;
}
export const isJsonOrNull = (value: unknown, maxBytes: number): value is string | null => value === null || isJson(value, maxBytes);

/** UTF-8 size of stored text. */
export const utf8Bytes = (text: string): number => Buffer.byteLength(text, 'utf8');

/** A page URL as stored (`noteUrl`: `http(s)`, no userinfo, no fragment, capped), or `null`. */
export const pageKey = (url: unknown): string | null => noteUrl(url);
/** Whether a stored URL is in its stored form (a tampered one is not). */
export const isStoredUrl = (value: unknown): value is string => typeof value === 'string' && noteUrl(value) === value;

/** Trimmed `text` if it is a string, non-blank and at most `max` UTF-16 code units after trimming; else `null`. */
export function trimmedText(text: unknown, max: number): string | null {
  if (typeof text !== 'string' || text.length > max * 4 + 1_024) return null;
  const value = text.trim();
  return value !== '' && value.length <= max ? value : null;
}

/** A retention policy as stored: `forever` with no value, `versions`/`days` with N in range. */
export function isRetention(mode: unknown, value: unknown): mode is RetentionMode {
  if (!isOneOf(RETENTION_MODES, mode)) return false;
  if (mode === 'forever') return value === null;
  return isCount(value, 1) && value <= (mode === 'versions' ? MAX_RETENTION_VERSIONS : MAX_RETENTION_DAYS);
}

/** A page of reads: `limit` clamped to 1…`MAX_HISTORY_PAGE`; a full page when it is omitted. */
export const pageSize = (limit: unknown): number => (limit === undefined ? MAX_HISTORY_PAGE : Math.min(Math.max(Math.trunc(Number(limit)) || 1, 1), MAX_HISTORY_PAGE));

/** `UUIDV7_PATTERN` and `SHA256_HEX_PATTERN` as SQL `GLOB` patterns (case-sensitive), for checks SQL must make itself. */
const HEX = (n: number) => '[0-9a-f]'.repeat(n);
export const UUIDV7_GLOB = `${HEX(8)}-${HEX(4)}-7${HEX(3)}-[89ab]${HEX(3)}-${HEX(12)}`;
export const SHA256_GLOB = HEX(64);

/** A column read no further than `max` characters plus one: a tampered huge value is never read whole, and fails its check. */
export const capped = (column: SQLiteColumn, max: number): SQL<unknown> => sql<unknown>`substr(${column}, 1, ${max + 1})`;

/** Ids per `IN (…)` list: well under SQLite's bound-parameter limit. */
export const IN_LIST_MAX = 500;
export function chunks<T>(list: readonly T[], size = IN_LIST_MAX): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Rows of a raw `db.all` as objects (the driver may answer each row as an array of columns, in select order). */
export function rowsOf<T extends Record<string, unknown>>(result: unknown, names: readonly (keyof T & string)[]): T[] {
  if (!Array.isArray(result)) return [];
  return result.map((row) => (Array.isArray(row) ? (Object.fromEntries(names.map((name, i) => [name, row[i]])) as T) : (row as T)));
}

// ---- Writes the repository's modules share (`repository.ts`, `readings.ts`, `workspace.ts`) ------

type Value = string | number | null;

/**
 * `INSERT INTO table (…) SELECT … WHERE condition`: the row is written only if `condition` holds
 * when the statement runs, inside the batch's transaction. Values are bound as given (booleans as 0/1).
 */
export function insertWhere<T extends SQLiteTable>(db: SessionDatabase, table: T, row: Partial<Record<keyof T['$inferInsert'] & string, Value>>, condition: SQL): BatchItem<'sqlite'> {
  const columns = getTableColumns(table) as Record<string, { name: string }>;
  const keys = Object.keys(row) as (keyof typeof row & string)[];
  const names = sql.join(
    keys.map((key) => sql.identifier(columns[key]!.name)),
    sql`, `,
  );
  const values = sql.join(
    keys.map((key) => sql`${row[key]}`),
    sql`, `,
  );
  return db.run(sql`INSERT INTO ${table} (${names}) SELECT ${values} WHERE ${condition}`);
}

/** The project is live (not tombstoned), checked inside the statement. */
export const liveProject = (projectId: string): SQL => sql`EXISTS (SELECT 1 FROM ci_projects WHERE id = ${projectId} AND deleted_at IS NULL)`;

/** Runs `items` in one transaction (the store's batch). */
export const batch = (db: SessionDatabase, items: BatchItem<'sqlite'>[]) => db.batch(items as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
