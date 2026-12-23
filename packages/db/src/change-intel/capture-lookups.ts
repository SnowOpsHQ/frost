import { sql, type SQL } from 'drizzle-orm';

/**
 * Two expressions over a capture that migration `0249`'s indexes store and `entryCaptures` asks for (the
 * same text in both, or SQLite reads the table). Text functions only: SQL never parses the stored JSON.
 *
 * `captureQuerySql`: the canonical search parameters from their `"query"` on (keys are sorted, so it
 * starts with the query; a quote inside a value is escaped, so nothing else reads `"query":`).
 *
 * `captureFiltersSql`: the parameters of the landed URL that may filter its results (`rankings.spec.ts`,
 * `SERP_FILTER_PARAMS`), as the URL has them (`&safe=active&tbs=qdr:w`: the first of each name, in this
 * list's order), or its whole query string when a name in it may be one of them percent-escaped; `NULL`
 * for none, which most captures are. A name with no `=` is that name with an empty value, as the URL reads
 * it: when it is the first, the ones after it do not count. So however many URLs a search lands at, they
 * come to a few such texts, and main reads the filters themselves from each (`serpFiltersOf`; a test holds
 * the two to one answer over thousands of odd URLs).
 */
export const captureQuerySql = (table = ''): string => `substr(${table}search_params, instr(${table}search_params, '"query":'))`;
/** Every engine's filter names (a test holds them to `SERP_FILTER_PARAMS`: a new one needs a migration). */
export const CAPTURE_FILTER_NAMES = ['df', 'kp', 'num', 'pws', 'safe', 'tbs'] as const;
/** A filter's name with a letter of it percent-escaped (`t%62s`), up to the first one that is. */
const ESCAPED_NAME_GLOBS = CAPTURE_FILTER_NAMES.flatMap((name) =>
  [...name].map((letter, at) => {
    const [high, low] = letter.charCodeAt(0).toString(16);
    return `*[?&]${name.slice(0, at)}%${high}[${low}${low!.toUpperCase()}]*`;
  }),
);
export function captureFiltersSql(table = ''): string {
  const url = `${table}page_url`;
  const query = `'&' || substr(${url}, instr(${url}, '?') + 1)`;
  const first = (name: string): string => {
    const at = `instr(${query}, '&${name}=')`;
    // The query up to there, and a bare name in it.
    const bare = `instr(substr(${query}, 1, ${at}), '&${name}&')`;
    // From its `&` up to the next one (or the end).
    return `CASE WHEN ${at} > 0 AND ${bare} = 0 THEN substr(${query}, ${at}, instr(substr(${query} || '&', ${at} + 1), '&')) ELSE '' END`;
  };
  return `CASE WHEN instr(${url}, '?') = 0 THEN NULL WHEN ${ESCAPED_NAME_GLOBS.map((glob) => `${url} GLOB '${glob}'`).join(' OR ')} THEN ${query} ELSE nullif(${CAPTURE_FILTER_NAMES.map(first).join(' || ')}, '') END`;
}

/**
 * `<table>_lanes(url, lane_key)`: the lanes of the captures (or versions) at each URL of `pages(url)`, each
 * once. Each next lane is searched for (`min` past the last), so a page with many captures costs what its
 * few lanes do.
 */
export function pageLanesSql(table: 'ci_captures' | 'ci_versions'): SQL {
  const [from, lanes] = [sql.raw(table), sql.raw(`${table}_lanes`)];
  return sql`
          ${lanes}_walk(url, lane_key) AS (
            SELECT url, (SELECT min(x.lane_key) FROM ${from} x WHERE x.page_url = pages.url) FROM pages
            UNION ALL SELECT w.url, (SELECT min(x.lane_key) FROM ${from} x WHERE x.page_url = w.url AND x.lane_key > w.lane_key) FROM ${lanes}_walk w WHERE w.lane_key IS NOT NULL
          ),
          ${lanes}(url, lane_key) AS MATERIALIZED (SELECT url, lane_key FROM ${lanes}_walk WHERE lane_key IS NOT NULL)`;
}
