/**
 * Spec: which stored numbers are a time that can be shown, ordered or paged by. A row can come from a
 * tampered file or another device: a number past the last time a `Date` can hold throws in every date
 * formatter, and a fraction is no cursor. Used by the reads of `packages/db` (`dated`, before any `LIMIT`)
 * and by the IPC schemas. Acceptance: `workspace-db.feature.md` and `browser-polish.feature.md`.
 */

/** The last time a `Date` can hold, in ms since the epoch. */
export const MAX_DATE_TIME = 8_640_000_000_000_000;

/** A whole number of ms since the epoch that a `Date` can hold. */
export const isDateTime = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_DATE_TIME;
