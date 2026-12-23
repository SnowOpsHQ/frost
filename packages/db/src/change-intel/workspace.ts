import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { MAX_PROJECT_PAGES, MAX_PROJECT_QUERIES, MAX_SEARCH_PARAMS_JSON_BYTES, UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import { isDateTime } from '@app/specs/date-range.spec';
import {
  CAPTURE_CADENCES,
  DOMAIN_MAX_CHARS,
  ENTRY_KINDS,
  MAX_PROJECT_COMPETITORS,
  MAX_PROJECT_TAGS,
  MAX_TAGS_PER_ENTRY,
  TAG_MAX_CHARS,
  type CaptureCadence,
  type EntryKind,
} from '@app/specs/workspace-db.spec';
import type { SessionDatabase } from '../client';
import { captureFiltersSql, captureQuerySql, pageLanesSql } from './capture-lookups';
import { batch, capped, dated, insertWhere, isCount, isHash, isId, isJson, isOneOf, isStoredUrl, isTime, liveProject, rowsOf, trimmedText } from './checks';
import { uuidv7 } from './ids';
import { ciCaptures, ciProjects } from './schema';
import { ciEntryTags, ciProjectCompetitors } from './workspace-schema';

// The project workspace (Phase 10 Task 1; spec `workspace-db.spec.ts`; acceptance
// `workspace-db.feature.md`, Repository): competitors, tags on pages and saved searches, and the
// project's device-local flags. Competitors and tags are Phase 6's mutable rows (UUIDv7 ids,
// tombstoned with `deleted_at` and `updated_at`, never deleted, one live row per key). The flags are
// columns of `ci_projects`, which syncs last-writer-wins on `updated_at`: their setters change their
// own column only and **never** `updated_at`, so a device-local star never beats a real rename
// (Decision 9). Values are checked both ways; a tampered row is skipped.

export interface Competitor {
  readonly id: string;
  readonly projectId: string;
  readonly domain: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface EntryTag {
  readonly id: string;
  readonly projectId: string;
  readonly entryKind: EntryKind;
  /** A `ci_project_pages` id (`page`) or a `ci_project_queries` id (`search`). */
  readonly entryId: string;
  readonly tag: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** A live project's workspace flags (columns of `ci_projects`; defaults on rows from before `0220`). */
export interface ProjectWorkspace {
  readonly projectId: string;
  readonly favorite: boolean;
  /** The site's lowercase host, or `null` (no site set). */
  readonly siteDomain: string | null;
  /** Whether the site's subdomains count as the site (on by default). */
  readonly siteSubdomains: boolean;
  readonly cadence: CaptureCadence;
  readonly autoCapture: boolean;
}

export interface SetEntryTagsInput {
  readonly projectId: string;
  readonly entryKind: EntryKind;
  readonly entryId: string;
  /** The entry's tags after the call (duplicates collapse). */
  readonly tags: readonly string[];
  readonly now: number;
}

export interface ProjectEntryCounts {
  readonly pages: number;
  readonly searches: number;
}

/** What a project's captures of one page or saved search hold. */
export interface EntryCaptures {
  /** How many different versions. */
  readonly versions: number;
  /** The newest usable time (`isDateTime`); `null`: captured, but none has one. */
  readonly lastCapturedAt: number | null;
  /** The newest version's stored change count against the one before it; `null` for a lane's first version. */
  readonly changeCount: number | null;
}

/** Captures of one search page: main tells from both which search it is (`searchKeyOf`, `serpFiltersOf`), which SQL cannot. */
export interface SearchLanding {
  readonly laneKey: string;
  /** The captures' search parameters (canonical JSON; the same for the whole lane). */
  readonly searchParamsJson: string;
  /** The parameters of the landed URLs that may filter their results, as a query string (`&tbs=qdr:w`); `null`: none. */
  readonly filterQuery: string | null;
}

/** The pages (by URL, as stored) and saved searches (each under a name of the caller's, with its own landings) asked for. */
export interface EntryCapturesFilter {
  readonly projectId: string;
  readonly pageUrls: readonly string[];
  readonly searches: readonly { readonly entry: string; readonly landings: readonly Pick<SearchLanding, 'laneKey' | 'filterQuery'>[] }[];
}

export interface WorkspaceOperations {
  /** Adds a competitor (its live row if it has one already); `null` if invalid, on Unfiled, past the cap or for a project that is not live. */
  addCompetitor(projectId: string, domain: string, now: number): Promise<Competitor | null>;
  /** Tombstones a live competitor of the project. */
  removeCompetitor(projectId: string, competitorId: string, now: number): Promise<boolean>;
  /** A project's live competitors, oldest first. */
  competitors(projectId: string): Promise<Competitor[]>;
  /**
   * Makes the entry's live tags exactly `tags` in one batch (the others tombstoned); answers them.
   * `null` (nothing written) for an entry that is not a live page or saved search of the live project,
   * an invalid tag, more than `MAX_TAGS_PER_ENTRY`, or a project that would hold more than
   * `MAX_PROJECT_TAGS` distinct tags.
   */
  setEntryTags(input: SetEntryTagsInput): Promise<EntryTag[] | null>;
  /** A project's live tags (every entry's), by entry, then tag. */
  projectTags(projectId: string): Promise<EntryTag[]>;
  /**
   * The startup sweep: tombstones the live competitors and tags of every tombstoned project (one
   * deleted through sync never runs `tombstoneProject` here), and the live tags of a tombstoned page
   * or saved search. Deletes nothing; answers how many rows it tombstoned.
   */
  tombstoneOrphanWorkspaceRows(now?: number): Promise<number>;
  /** The flag setters: a live project only; never `updated_at`. */
  setProjectFavorite(id: string, favorite: boolean): Promise<boolean>;
  /** A lowercase host of at most `DOMAIN_MAX_CHARS`, or `null`; never on Unfiled. */
  setProjectSite(id: string, domain: string | null, subdomains: boolean): Promise<boolean>;
  setProjectCadence(id: string, cadence: CaptureCadence): Promise<boolean>;
  setProjectAutoCapture(id: string, on: boolean): Promise<boolean>;
  /** A live project's flags. */
  projectWorkspace(id: string): Promise<ProjectWorkspace | null>;
  /** The flags of the live projects of `ids`, Unfiled first, then by creation (as `projects()`). */
  projectWorkspaces(ids: readonly string[]): Promise<ProjectWorkspace[]>;
  /** The newest `source = 'project'` capture's time of the project (for "due"), or `null`. */
  lastProjectRunAt(projectId: string): Promise<number | null>;
  /**
   * The newest capture time, of any source (manual, project run, …), of each live project of `ids`, in
   * one statement: a project with no capture is absent, one whose captures have no usable time is
   * `null`. For the project list's `last-captured` sort.
   */
  projectsLastCapturedAt(ids: readonly string[]): Promise<Map<string, number | null>>;
  /** How many live pages and saved searches each live project of `ids` holds, in one grouped read: a project with neither is absent. */
  projectEntryCounts(ids: readonly string[]): Promise<Map<string, ProjectEntryCounts>>;
  /** Where the project's captures of result pages for `queries` (exact text) landed, each landing once. */
  searchLandings(projectId: string, queries: readonly string[]): Promise<SearchLanding[]>;
  /**
   * What the project's captures of each page and saved search asked for hold; one never captured is
   * absent. A page's captures are those at its URL and the others of their lanes (one search lands at
   * many URLs); a saved search's are those of the landings given for it.
   */
  entryCaptures(filter: EntryCapturesFilter): Promise<{ readonly pages: ReadonlyMap<string, EntryCaptures>; readonly searches: ReadonlyMap<string, EntryCaptures> }>;
}

/** A stored host: lowercase letters, digits, `-`, `_` in dot-separated labels (punycode for IDN), or a bracketed IPv6 literal. */
const HOST_PATTERN = /^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*|\[[0-9a-f:.]+\])$/;
export const isDomain = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= DOMAIN_MAX_CHARS && HOST_PATTERN.test(value);
// Control characters are never part of a tag.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** A tag: 1…`TAG_MAX_CHARS` code units, no white space around it, no control characters. */
export const isTag = (value: unknown): value is string => typeof value === 'string' && trimmedText(value, TAG_MAX_CHARS) === value && !CONTROL.test(value);
const isFlag = (value: unknown): value is 0 | 1 => value === 0 || value === 1;

/** Most live tags a project can hold (every page and saved search at its cap). */
const MAX_PROJECT_TAG_ROWS = (MAX_PROJECT_PAGES + MAX_PROJECT_QUERIES) * MAX_TAGS_PER_ENTRY;

/** How a lane's newest version of the project's is looked for (`capturesOf`): among its last ones, then by how much there is to read. */
const LAST_VERSIONS = 10;
const FEW_LANDINGS = 10;
const FEW_CAPTURES = 1_000;

const competitorColumns = {
  id: ciProjectCompetitors.id,
  projectId: capped(ciProjectCompetitors.projectId, 36),
  domain: capped(ciProjectCompetitors.domain, DOMAIN_MAX_CHARS),
  createdAt: ciProjectCompetitors.createdAt,
  updatedAt: ciProjectCompetitors.updatedAt,
};
function competitorOf(row: { [K in keyof typeof competitorColumns]: unknown }): Competitor | null {
  const { id, projectId, domain, createdAt, updatedAt } = row;
  return isId(id) && isId(projectId) && isDomain(domain) && isTime(createdAt) && isTime(updatedAt) ? { id, projectId, domain, createdAt, updatedAt } : null;
}

const tagColumns = {
  id: ciEntryTags.id,
  projectId: capped(ciEntryTags.projectId, 36),
  entryKind: capped(ciEntryTags.entryKind, 16),
  entryId: capped(ciEntryTags.entryId, 36),
  tag: capped(ciEntryTags.tag, TAG_MAX_CHARS),
  createdAt: ciEntryTags.createdAt,
  updatedAt: ciEntryTags.updatedAt,
};
function tagOf(row: { [K in keyof typeof tagColumns]: unknown }): EntryTag | null {
  const { id, projectId, entryKind, entryId, tag, createdAt, updatedAt } = row;
  return isId(id) && isId(projectId) && isOneOf(ENTRY_KINDS, entryKind) && isId(entryId) && isTag(tag) && isTime(createdAt) && isTime(updatedAt) ? { id, projectId, entryKind, entryId, tag, createdAt, updatedAt } : null;
}

// Raw values (no Drizzle boolean mapping), so a tampered flag is seen.
const workspaceColumns = {
  id: ciProjects.id,
  favorite: sql<unknown>`${ciProjects.favorite}`,
  siteDomain: capped(ciProjects.siteDomain, DOMAIN_MAX_CHARS),
  siteSubdomains: sql<unknown>`${ciProjects.siteSubdomains}`,
  cadence: capped(ciProjects.captureCadence, 16),
  autoCapture: sql<unknown>`${ciProjects.autoCapture}`,
};
function workspaceOf(row: { [K in keyof typeof workspaceColumns]: unknown }): ProjectWorkspace | null {
  const { id, favorite, siteDomain, siteSubdomains, cadence, autoCapture } = row;
  if (!isId(id) || !isFlag(favorite) || !(siteDomain === null || isDomain(siteDomain)) || !isFlag(siteSubdomains) || !isOneOf(CAPTURE_CADENCES, cadence) || !isFlag(autoCapture)) return null;
  return { projectId: id, favorite: favorite === 1, siteDomain, siteSubdomains: siteSubdomains === 1, cadence, autoCapture: autoCapture === 1 };
}

const present = <T>(value: T | null): value is T => value !== null;

/** The entry is a live page or saved search of the project, checked inside the statement. */
const liveEntry = (projectId: string, kind: EntryKind, entryId: string): SQL =>
  kind === 'page'
    ? sql`EXISTS (SELECT 1 FROM ci_project_pages WHERE id = ${entryId} AND project_id = ${projectId} AND deleted_at IS NULL)`
    : sql`EXISTS (SELECT 1 FROM ci_project_queries WHERE id = ${entryId} AND project_id = ${projectId} AND deleted_at IS NULL)`;
const deletedProject = sql`project_id IN (SELECT p.id FROM ci_projects p WHERE p.deleted_at IS NOT NULL)`;

export function createWorkspaceOperations(db: SessionDatabase): WorkspaceOperations {
  /** Sets a live project's flag columns, leaving `updated_at` as it is (Decision 9). */
  const setFlags = async (id: string, set: Partial<typeof ciProjects.$inferInsert>): Promise<boolean> => {
    const rows = await db
      .update(ciProjects)
      .set(set)
      .where(and(eq(ciProjects.id, id), isNull(ciProjects.deletedAt)))
      .returning({ id: ciProjects.id });
    return rows.length > 0;
  };
  /** Whether the project is live and the entry is a live page or saved search of it. */
  const entryIsLive = async (projectId: string, kind: EntryKind, entryId: string): Promise<boolean> =>
    (
      await db
        .select({ id: ciProjects.id })
        .from(ciProjects)
        .where(and(eq(ciProjects.id, projectId), isNull(ciProjects.deletedAt), liveEntry(projectId, kind, entryId)))
        .limit(1)
    ).length > 0;
  const entryTags = async (projectId: string, kind: EntryKind, entryId: string) =>
    (
      await db
        .select(tagColumns)
        .from(ciEntryTags)
        .where(and(eq(ciEntryTags.projectId, projectId), eq(ciEntryTags.entryKind, kind), eq(ciEntryTags.entryId, entryId), isNull(ciEntryTags.deletedAt)))
        .orderBy(asc(ciEntryTags.createdAt), asc(ciEntryTags.id))
        .limit(MAX_PROJECT_TAG_ROWS)
    )
      .map(tagOf)
      .filter(present);
  /** The live projects of `ids`: exactly those, so what is read of a (cut) list is of the projects in it. */
  const liveAmong = (ids: readonly string[]) => and(isNull(ciProjects.deletedAt), sql`${ciProjects.id} IN (SELECT value FROM json_each(${JSON.stringify(ids.filter(isId))}))`);
  const liveWorkspaces = (ids: readonly string[]) =>
    db
      .select(workspaceColumns)
      .from(ciProjects)
      .where(liveAmong(ids))
      .orderBy(desc(sql`${ciProjects.id} = ${UNFILED_PROJECT_ID}`), asc(ciProjects.createdAt), asc(ciProjects.id));

  /** Captures of one lane read together: those of the project in lane `laneKey` that landed with one of `landings`. */
  type Group = readonly [name: string, laneKey: string, landings: readonly (string | null)[]];
  /** What the captures of one group hold. */
  interface GroupCaptures extends EntryCaptures {
    /** When its newest version was stored. */
    readonly newestAt: number;
  }
  const landed = sql.raw(captureFiltersSql('c.'));
  const queryOf = sql.raw(captureQuerySql('c.'));

  /**
   * `landings(lane_key, landed)`: the filter parameters the project's captures in the lanes of
   * `lanes(lane_key)` landed with, each once. Each next one is searched for (`min` past the last): a lane
   * may hold many captures, and they land with few.
   */
  const landingsSql = (projectId: string): SQL => {
    const inLane = (lane: SQL) => sql`FROM ci_captures c WHERE c.project_id = ${projectId} AND c.lane_key = ${lane}`;
    return sql`
          filtered(lane_key, landed) AS (
            SELECT lane_key, (SELECT min(${landed}) ${inLane(sql`lanes.lane_key`)} AND ${landed} > '') FROM lanes
            UNION ALL SELECT lane_key, (SELECT min(${landed}) ${inLane(sql`filtered.lane_key`)} AND ${landed} > filtered.landed) FROM filtered WHERE filtered.landed IS NOT NULL
          ),
          landings(lane_key, landed) AS (
            SELECT lane_key, NULL FROM lanes WHERE EXISTS (SELECT 1 ${inLane(sql`lanes.lane_key`)} AND ${landed} IS NULL)
            UNION ALL SELECT lane_key, landed FROM filtered WHERE landed IS NOT NULL
          )`;
  };

  /**
   * What the captures of `groups` hold, by group: how many versions, the last capture and
   * the newest version the project captured (the lane's order, `(created_at, id)`, of those with a usable time). Everything is searched by
   * project and lane, and no snapshot is read. A group costs what its captures do, so entries that share
   * one ask for it once (`together`).
   */
  const capturesOf = async (projectId: string, groups: readonly Group[]): Promise<Map<string, GroupCaptures>> => {
    const out = new Map<string, GroupCaptures>();
    if (groups.length === 0) return out;
    const own = sql`json_each(held.landings) t CROSS JOIN ci_captures c ON c.project_id = ${projectId} AND c.lane_key = held.lane_key AND ${landed} IS t.value`;
    const isOwn = (version: SQL) => sql`EXISTS (SELECT 1 FROM ${own} AND c.version_id = ${version}.id)`;
    const newestFirst = (version: SQL) => sql`ORDER BY ${version}.created_at DESC, ${version}.id DESC LIMIT 1`;
    const [v, last] = [sql`v`, sql`last`];
    const fewLandings = sql`json_array_length(held.landings) <= ${FEW_LANDINGS}`;
    // One read of each group's captures, never sorted (a grouped join would copy every one). The newest
    // version is mostly one of the lane's last few. If not, another project captures the lane too, and may
    // hold many of one this one holds few of, or the other way round: of few captures, or ones that landed
    // in many ways, it is found from those, else down the lane from its newest.
    const found = await db.all(sql`
          WITH held(entry, lane_key, landings) AS MATERIALIZED (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(${JSON.stringify(groups)})),
          newest(entry, counts, id) AS MATERIALIZED (
            SELECT held.entry, (SELECT json_array(count(DISTINCT c.version_id), max(CASE WHEN ${dated(sql.raw('c.created_at'))} THEN c.created_at END)) FROM ${own}),
              coalesce(
                CASE WHEN ${fewLandings} THEN (SELECT last.id FROM (SELECT v.id, v.created_at FROM ci_versions v WHERE v.lane_key = held.lane_key AND ${dated(sql.raw('v.created_at'))} ORDER BY v.created_at DESC, v.id DESC LIMIT ${LAST_VERSIONS}) last WHERE ${isOwn(last)} ${newestFirst(last)}) END,
                CASE WHEN NOT ${fewLandings} OR (SELECT count(*) FROM (SELECT 1 FROM ${own} LIMIT ${FEW_CAPTURES + 1})) <= ${FEW_CAPTURES}
                  THEN (SELECT v.id FROM ${own} CROSS JOIN ci_versions v ON v.id = c.version_id WHERE ${dated(sql.raw('v.created_at'))} ${newestFirst(v)})
                  ELSE (SELECT v.id FROM ci_versions v WHERE v.lane_key = held.lane_key AND ${dated(sql.raw('v.created_at'))} AND ${isOwn(v)} ${newestFirst(v)}) END
              )
            FROM held
          )
          SELECT newest.entry AS "entry", json_extract(newest.counts, '$[0]') AS "versions", json_extract(newest.counts, '$[1]') AS "lastAt", v.created_at AS "newestAt",
            (SELECT d.change_count FROM ci_diffs d WHERE d.to_version_id = v.id LIMIT 1) AS "changes"
          FROM newest LEFT JOIN ci_versions v ON v.id = newest.id`);
    for (const { entry, versions, lastAt, newestAt, changes } of rowsOf<Record<'entry' | 'versions' | 'lastAt' | 'newestAt' | 'changes', unknown>>(found, ['entry', 'versions', 'lastAt', 'newestAt', 'changes'])) {
      // What is known stays known: a time that cannot be used takes no count with it.
      if (typeof entry !== 'string' || !isCount(versions, 1)) continue;
      out.set(entry, { versions, lastCapturedAt: isDateTime(lastAt) ? lastAt : null, changeCount: isCount(changes) ? changes : null, newestAt: typeof newestAt === 'number' ? newestAt : -Infinity });
    }
    return out;
  };

  /** Each entry's groups together (`groups`, by entry); an entry with no captures is absent. */
  const together = (groups: ReadonlyMap<string, readonly string[]>, held: ReadonlyMap<string, GroupCaptures>): Map<string, EntryCaptures> => {
    const out = new Map<string, EntryCaptures>();
    for (const [entry, names] of groups) {
      const parts = names.flatMap((name) => held.get(name) ?? []);
      if (parts.length === 0) continue;
      const newest = parts.reduce((best, part) => (part.newestAt > best.newestAt ? part : best));
      out.set(entry, { versions: parts.reduce((sum, part) => sum + part.versions, 0), lastCapturedAt: parts.reduce<number | null>((last, { lastCapturedAt: at }) => (at === null ? last : Math.max(at, last ?? 0)), null), changeCount: newest.changeCount });
    }
    return out;
  };

  const operations: WorkspaceOperations = {
    // ---- Competitors ----

    async addCompetitor(projectId, domain, now) {
      if (!isId(projectId) || projectId === UNFILED_PROJECT_ID || !isDomain(domain) || !isTime(now)) return null;
      // A project that is not live answers nothing, not even a row it still has.
      if ((await db.select({ id: ciProjects.id }).from(ciProjects).where(and(eq(ciProjects.id, projectId), isNull(ciProjects.deletedAt))).limit(1)).length === 0) return null;
      const live = and(eq(ciProjectCompetitors.projectId, projectId), eq(ciProjectCompetitors.domain, domain), isNull(ciProjectCompetitors.deletedAt));
      const [existing] = await db.select(competitorColumns).from(ciProjectCompetitors).where(live).limit(1);
      if (existing) return competitorOf(existing);
      const row = { id: uuidv7(now), projectId, domain, createdAt: now, updatedAt: now, deletedAt: null };
      const room = sql`(SELECT count(*) FROM ci_project_competitors WHERE project_id = ${projectId} AND deleted_at IS NULL) < ${MAX_PROJECT_COMPETITORS}`;
      await batch(db, [insertWhere(db, ciProjectCompetitors, row, sql`${liveProject(projectId)} AND ${room}`)]);
      const [added] = await db.select(competitorColumns).from(ciProjectCompetitors).where(eq(ciProjectCompetitors.id, row.id)).limit(1);
      return added ? competitorOf(added) : null;
    },

    async removeCompetitor(projectId, competitorId, now) {
      if (!isId(projectId) || !isId(competitorId) || !isTime(now)) return false;
      const rows = await db
        .update(ciProjectCompetitors)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(eq(ciProjectCompetitors.id, competitorId), eq(ciProjectCompetitors.projectId, projectId), isNull(ciProjectCompetitors.deletedAt)))
        .returning({ id: ciProjectCompetitors.id });
      return rows.length > 0;
    },

    async competitors(projectId) {
      if (!isId(projectId)) return [];
      const rows = await db
        .select(competitorColumns)
        .from(ciProjectCompetitors)
        .where(and(eq(ciProjectCompetitors.projectId, projectId), isNull(ciProjectCompetitors.deletedAt)))
        .orderBy(asc(ciProjectCompetitors.createdAt), asc(ciProjectCompetitors.id))
        .limit(MAX_PROJECT_COMPETITORS);
      return rows.map(competitorOf).filter(present);
    },

    // ---- Tags ----

    async setEntryTags(input) {
      if (typeof input !== 'object' || input === null) return null;
      const { projectId, entryKind, entryId, tags, now } = input;
      if (!isId(projectId) || !isOneOf(ENTRY_KINDS, entryKind) || !isId(entryId) || !isTime(now) || !Array.isArray(tags) || tags.length > MAX_TAGS_PER_ENTRY * 4) return null;
      const wanted = [...new Set(tags)];
      if (wanted.length > MAX_TAGS_PER_ENTRY || !wanted.every(isTag)) return null;
      if (!(await entryIsLive(projectId, entryKind, entryId))) return null;

      const current = await entryTags(projectId, entryKind, entryId);
      const have = new Set(current.map((tag) => tag.tag));
      const removed = current.filter((tag) => !wanted.includes(tag.tag)).map((tag) => tag.tag);
      const added = wanted.filter((tag) => !have.has(tag));
      // The project's distinct live tags afterwards, within its cap.
      const others = await db
        .selectDistinct({ tag: capped(ciEntryTags.tag, TAG_MAX_CHARS) })
        .from(ciEntryTags)
        .where(and(eq(ciEntryTags.projectId, projectId), isNull(ciEntryTags.deletedAt), sql`NOT (${ciEntryTags.entryKind} = ${entryKind} AND ${ciEntryTags.entryId} = ${entryId})`))
        .limit(MAX_PROJECT_TAG_ROWS);
      if (new Set([...others.map((row) => row.tag), ...wanted]).size > MAX_PROJECT_TAGS) return null;
      if (removed.length + added.length === 0) return current;

      const gone = { deletedAt: now, updatedAt: now };
      const items = [];
      if (removed.length > 0) {
        items.push(
          db
            .update(ciEntryTags)
            .set(gone)
            .where(and(eq(ciEntryTags.entryKind, entryKind), eq(ciEntryTags.entryId, entryId), isNull(ciEntryTags.deletedAt), inArray(ciEntryTags.tag, removed))),
        );
      }
      for (const tag of added) {
        const row = { id: uuidv7(now), projectId, entryKind, entryId, tag, createdAt: now, updatedAt: now, deletedAt: null };
        // The caps again, inside the transaction (after the removals above).
        const condition = sql`${liveProject(projectId)} AND ${liveEntry(projectId, entryKind, entryId)}
          AND NOT EXISTS (SELECT 1 FROM ci_entry_tags WHERE entry_kind = ${entryKind} AND entry_id = ${entryId} AND tag = ${tag} AND deleted_at IS NULL)
          AND (SELECT count(*) FROM ci_entry_tags WHERE entry_kind = ${entryKind} AND entry_id = ${entryId} AND deleted_at IS NULL) < ${MAX_TAGS_PER_ENTRY}
          AND (EXISTS (SELECT 1 FROM ci_entry_tags WHERE project_id = ${projectId} AND tag = ${tag} AND deleted_at IS NULL)
            OR (SELECT count(DISTINCT tag) FROM ci_entry_tags WHERE project_id = ${projectId} AND deleted_at IS NULL) < ${MAX_PROJECT_TAGS})`;
        items.push(insertWhere(db, ciEntryTags, row, condition));
      }
      await batch(db, items);
      return entryTags(projectId, entryKind, entryId);
    },

    async projectTags(projectId) {
      if (!isId(projectId)) return [];
      const rows = await db
        .select(tagColumns)
        .from(ciEntryTags)
        .where(and(eq(ciEntryTags.projectId, projectId), isNull(ciEntryTags.deletedAt)))
        .orderBy(asc(ciEntryTags.entryKind), asc(ciEntryTags.entryId), asc(ciEntryTags.tag), asc(ciEntryTags.id))
        .limit(MAX_PROJECT_TAG_ROWS);
      return rows.map(tagOf).filter(present);
    },

    async tombstoneOrphanWorkspaceRows(now = Date.now()) {
      if (!isTime(now)) return 0;
      const gone = { deletedAt: now, updatedAt: now };
      const [competitors, tags] = await db.batch([
        db
          .update(ciProjectCompetitors)
          .set(gone)
          .where(and(isNull(ciProjectCompetitors.deletedAt), deletedProject))
          .returning({ id: ciProjectCompetitors.id }),
        db
          .update(ciEntryTags)
          .set(gone)
          .where(
            and(
              isNull(ciEntryTags.deletedAt),
              or(
                deletedProject,
                sql`(entry_kind = 'page' AND entry_id IN (SELECT g.id FROM ci_project_pages g WHERE g.deleted_at IS NOT NULL))`,
                sql`(entry_kind = 'search' AND entry_id IN (SELECT q.id FROM ci_project_queries q WHERE q.deleted_at IS NOT NULL))`,
              ),
            ),
          )
          .returning({ id: ciEntryTags.id }),
      ]);
      return competitors.length + tags.length;
    },

    // ---- Project flags (never `updated_at`) ----

    async setProjectFavorite(id, favorite) {
      if (!isId(id) || typeof favorite !== 'boolean') return false;
      return setFlags(id, { favorite });
    },

    async setProjectSite(id, domain, subdomains) {
      if (!isId(id) || id === UNFILED_PROJECT_ID || !(domain === null || isDomain(domain)) || typeof subdomains !== 'boolean') return false;
      return setFlags(id, { siteDomain: domain, siteSubdomains: subdomains });
    },

    async setProjectCadence(id, cadence) {
      if (!isId(id) || !isOneOf(CAPTURE_CADENCES, cadence)) return false;
      return setFlags(id, { captureCadence: cadence });
    },

    async setProjectAutoCapture(id, on) {
      if (!isId(id) || typeof on !== 'boolean') return false;
      return setFlags(id, { autoCapture: on });
    },

    async projectWorkspace(id) {
      if (!isId(id)) return null;
      const [row] = await liveWorkspaces([id]);
      return row ? workspaceOf(row) : null;
    },

    async projectWorkspaces(ids) {
      return (await liveWorkspaces(ids)).map(workspaceOf).filter(present);
    },

    async lastProjectRunAt(projectId) {
      if (!isId(projectId)) return null;
      const [row] = await db
        .select({ at: sql<unknown>`max(${ciCaptures.createdAt})` })
        .from(ciCaptures)
        .where(and(eq(ciCaptures.projectId, projectId), eq(ciCaptures.source, 'project'), dated(ciCaptures.createdAt)));
      return row && isDateTime(row.at) ? row.at : null;
    },

    async projectsLastCapturedAt(ids) {
      // Each project's is the end of its `(project_id, created_at)` index: a grouped `max` would read every capture.
      const rows = await db
        .select({
          projectId: capped(ciProjects.id, 36),
          at: sql<unknown>`(SELECT max(c.created_at) FROM ci_captures c WHERE c.project_id = ci_projects.id AND ${dated(sql.raw('c.created_at'))})`,
          captured: sql<unknown>`EXISTS (SELECT 1 FROM ci_captures c WHERE c.project_id = ci_projects.id)`,
        })
        .from(ciProjects)
        .where(liveAmong(ids));
      const out = new Map<string, number | null>();
      for (const { projectId, at, captured } of rows) if (isId(projectId) && captured === 1) out.set(projectId, isDateTime(at) ? at : null);
      return out;
    },

    async projectEntryCounts(ids) {
      const live = (table: SQL) => sql`(SELECT count(*) FROM ${table} e WHERE e.project_id = ci_projects.id AND e.deleted_at IS NULL)`;
      const rows = await db
        .select({ projectId: capped(ciProjects.id, 36), pages: sql<unknown>`${live(sql`ci_project_pages`)}`, searches: sql<unknown>`${live(sql`ci_project_queries`)}` })
        .from(ciProjects)
        .where(liveAmong(ids));
      const out = new Map<string, ProjectEntryCounts>();
      for (const { projectId, pages, searches } of rows) if (isId(projectId) && isCount(pages) && isCount(searches) && pages + searches > 0) out.set(projectId, { pages, searches });
      return out;
    },

    async searchLandings(projectId, queries) {
      const asked = [...new Set(queries.filter((query) => typeof query === 'string' && query !== ''))];
      if (!isId(projectId) || asked.length === 0) return [];
      // The canonical parameters go on with `,` after the query, whatever its next key: from there up to the next character.
      const ranges = asked.map((query) => [`"query":${JSON.stringify(query)},`, `"query":${JSON.stringify(query)}-`]);
      const found = await db.all(sql`
          WITH RECURSIVE ranges(low, high) AS (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(${JSON.stringify(ranges)})),
          lanes(lane_key) AS MATERIALIZED (
            SELECT DISTINCT c.lane_key FROM ranges CROSS JOIN ci_captures c ON c.project_id = ${projectId} AND ${queryOf} >= ranges.low AND ${queryOf} < ranges.high AND c.search_params IS NOT NULL
          ),
          searches(lane_key, params) AS MATERIALIZED (
            SELECT lane_key, (SELECT substr(c.search_params, 1, ${MAX_SEARCH_PARAMS_JSON_BYTES + 1}) FROM ci_captures c WHERE c.project_id = ${projectId} AND c.lane_key = lanes.lane_key LIMIT 1) FROM lanes
          ),${landingsSql(projectId)}
          SELECT s.lane_key AS "laneKey", s.params AS "params", l.landed AS "landed" FROM landings l JOIN searches s ON s.lane_key = l.lane_key`);
      return rowsOf<Record<'laneKey' | 'params' | 'landed', unknown>>(found, ['laneKey', 'params', 'landed']).flatMap(({ laneKey, params, landed: filterQuery }) =>
        isHash(laneKey) && isJson(params, MAX_SEARCH_PARAMS_JSON_BYTES) && (filterQuery === null || typeof filterQuery === 'string') ? [{ laneKey, searchParamsJson: params, filterQuery }] : [],
      );
    },

    async entryCaptures({ projectId, pageUrls, searches }) {
      if (!isId(projectId)) return { pages: new Map(), searches: new Map() };
      const urls = [...new Set(pageUrls.filter(isStoredUrl))];
      // Each page's lanes, and where the captures of each lane landed, a lane once however many pages share it
      // (one search lands at many URLs, and each of them may be saved).
      const found =
        urls.length === 0
          ? []
          : await db.all(sql`
          WITH RECURSIVE pages(url) AS (SELECT value FROM json_each(${JSON.stringify(urls)})),${pageLanesSql('ci_captures')},
          held(url, lane_key) AS MATERIALIZED (
            SELECT url, lane_key FROM ci_captures_lanes l WHERE EXISTS (SELECT 1 FROM ci_captures c WHERE c.page_url = l.url AND c.lane_key = l.lane_key AND c.project_id = ${projectId})
          ),
          lanes(lane_key) AS MATERIALIZED (SELECT DISTINCT lane_key FROM held),${landingsSql(projectId)}
          SELECT url AS "url", lane_key AS "laneKey", NULL AS "landed" FROM held
          UNION ALL SELECT NULL, lane_key, landed FROM landings`);
      const pages = new Map<string, string[]>();
      const ofLanes = new Map<string, (string | null)[]>();
      for (const { url, laneKey, landed: filterQuery } of rowsOf<Record<'url' | 'laneKey' | 'landed', unknown>>(found, ['url', 'laneKey', 'landed'])) {
        if (!isHash(laneKey) || !(filterQuery === null || typeof filterQuery === 'string')) continue;
        if (typeof url === 'string') pages.set(url, [...(pages.get(url) ?? []), laneKey]);
        else if (ofLanes.has(laneKey)) ofLanes.get(laneKey)!.push(filterQuery);
        else ofLanes.set(laneKey, [filterQuery]);
      }
      // A saved search's group is a lane and the landings given for it there.
      const saved = new Map<string, string[]>();
      const ofSearches = new Map<string, Group>();
      for (const { entry, landings } of searches) {
        const lanes = new Map<string, Set<string | null>>();
        for (const { laneKey, filterQuery } of landings) lanes.set(laneKey, (lanes.get(laneKey) ?? new Set()).add(filterQuery));
        const groups = [...lanes].map(([laneKey, of]): Group => {
          const landings = [...of].sort();
          return [JSON.stringify([laneKey, landings]), laneKey, landings];
        });
        saved.set(entry, groups.map(([name]) => name));
        for (const group of groups) ofSearches.set(group[0], group);
      }
      const ofPages = [...ofLanes].map(([laneKey, landings]): Group => [laneKey, laneKey, landings]);
      return { pages: together(pages, await capturesOf(projectId, ofPages)), searches: together(saved, await capturesOf(projectId, [...ofSearches.values()])) };
    },
  };
  return operations;
}
