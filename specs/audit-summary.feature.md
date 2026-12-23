# Feature: the audit summary of a page

Spec: `specs/audit-summary.spec.ts` (`PageAuditSummary`, `findingsToFix`, `worstSeverity`,
`pageAuditSummary`, `AUDIT_SUMMARY_MIGRATION_ID`), `specs/audit-summary.schema.ts`
(`PageAuditSummarySchema`). Surface polish, row 2 (`docs/plans/surface-polish.md`). Builds on
`seo-sidebar.feature.md` (Auditor) and `browser-session-db.feature.md` (Visits, Batched writes). Shown by
the Tab Strip and the Chrome Row (`tabs.feature.md`), the Status Bar (`browser-chrome.feature.md`), the
Start View and History (`browser-polish.feature.md`).

## Behaviour
- **What it is.** For a page frost audited: how many findings there are to fix, the count of each
  severity, the worst severity, and when it was audited. Numbers, a severity and a time: no URL of its
  own, no title, no rule, no finding, nothing the page said.
- **One rule.** "To fix" is errors plus warnings; a notice (`info`) is neither to fix nor a mark on
  the SEO Rail. `findingsToFix` is that rule, and the Overview's "N to fix" uses it too.
- **One wording** (`renderer/audit-summary-view.ts`). The mark is the worst severity while there is
  something to fix, else a pass, as the SEO Rail's. The words are "3 to fix" and "Nothing to fix"; the
  counts "1 error, 2 warnings" leave out a zero and never count notices. The time is the time of day for
  today, else the date. Without a summary a surface draws nothing. (`audit-summary-words`)
- **On an open tab, in memory.** A tab keeps the summary of the last ready audit of the page it shows,
  also while it is in the background: background tabs are still never audited
  (`audit-active-tab-only`). It stays while the same URL is audited again, reloads, or its next audit
  fails, until a newer audit replaces it. Moving to another URL (fragment aside) clears it, in the
  background too, and a failed load or a crash does as well. Coming back to the first URL does not
  bring it back, nor does an audit of it that was still under way. It reaches the chrome as `auditSummary` on the tab in
  the state `browser.watch` answers, absent when there is none.
- **Beside the visit, on disk.** The counts and the time are four nullable columns of the page's
  `recent_visits` row (`audit_errors`, `audit_warnings`, `audit_infos`, `audited_at`; migration
  `AUDIT_SUMMARY_MIGRATION_ID`). A summary only ever updates a row that exists or is being written
  with it: it never creates a visit, counts as one, or moves its time. So a page that never enters
  history (a location tab, a page whose visit was deleted) stores nothing.
  - **It goes with the visit** (deleting one entry, clearing all or a range of history, retention,
    Clear Browsing Data, the `MAX_RECENT_VISITS` cap): the row is the only place it is. Open tabs keep
    theirs in memory, as they keep their audit. (Decision: columns, not a table of their own, which
    every one of those paths would have to remember to clear.)
  - A visit row's URL keeps its fragment while an audit ignores it. A fragment-only change keeps the
    tab's summary and stores it for the new URL's row as well, with no new audit.
  - **No older than the visit it is stored with.** A page still open after its visit was deleted may
    report once more. If it is then visited again within the same batch, the new row does not take that
    summary; a row that already exists does.
  - **Read back with distrust.** A count or time that is not a whole number in range, or a set with one
    missing, is no summary; the visit is still listed. "To fix" and the worst severity are worked out
    from the counts, never stored, so they cannot disagree with them.
  - It reaches the chrome as `auditSummary` on each visit `history.jumpBackIn` and `history.list`
    answer, absent when there is none (the page was never audited).
- **Writes are coalesced, with no timer of their own (Decision).** A summary joins the session
  writer's pending entry for its URL and is written in that batch: at most one transaction per
  `SESSION_WRITE_BATCH_MS`, one update per URL, the last summary winning. A page re-audited many times
  a second costs what one audit costs. Rejected: writing each audit through (an audit storm would be a
  write storm); a longer debounce of its own (a second timer to flush on quit and to drop on clear, for
  a saving the batch already makes).
- **It stays on this machine.** Sync mirrors `SYNC_TABLES` only, and `recent_visits` is not one of
  them. Nothing sends a summary anywhere.

## Rules (`packages/seo-core/src/__tests__/audit-summary.test.ts`)
- **Scenario: summary-counts-and-worst** — errors and warnings are to fix, notices are not; the worst
  severity is the first of `SEO_SEVERITIES` with a finding, `null` with none.
- **Scenario: summary-agrees-with-the-rail** — over every mix of severities, there is something to fix
  exactly when a rail mark over the same findings (`panelStatus`) is not `pass`, and the worst severity
  is the one that mark shows.
- **Scenario: summary-refuses-bad-values** — a negative, fractional, missing, textual, infinite or
  out-of-range count or time gives `null`.

## Database (`packages/db/src/__tests__/audit-summary.test.ts`)
- **Scenario: audit-summary-migration** — a database from before the migration keeps its visits, which
  have no summary; the migration follows every earlier one and runs once.
- **Scenario: audit-summary-round-trip** — a visit written with a summary answers it from
  `jumpBackIn`; a later summary replaces it; a later visit without one keeps it; `list`
  carries the same summary, and leaves it out for a visit that has none.
- **Scenario: audit-summary-never-creates-a-visit** — a summary for a URL without a row stores nothing;
  one for a known URL changes neither its count nor its time.
- **Scenario: audit-summary-goes-with-the-visit** — after deleting the entry, clearing history,
  clearing a range, retention and Clear Browsing Data, visiting the page again answers no summary.
- **Scenario: audit-summary-ignores-bad-stored-values** — text, negative, fractional, missing and
  64-bit values in the columns answer the visit without a summary, and never fail the read.
- **Scenario: audit-summary-writes-coalesce** — a thousand summaries of one page within
  `SESSION_WRITE_BATCH_MS` are one write holding the last one.
- **Scenario: audit-summary-pending-dropped** — a pending summary is dropped by deleting its visit and
  by clearing history or browsing data.
- **Scenario: audit-summary-older-than-the-visit** — a summary that arrived before a page's first
  visit in the batch is stored only in a row that exists; one that arrived after it, in a new row too.
- **Scenario: audit-summary-not-synced** — `SYNC_TABLES` does not name `recent_visits`.

## Tabs (`apps/desktop/src/main/seo/__tests__/audit-summary.test.ts`; the controller with fakes)
- **Scenario: tab-summary-follows-the-audit** — none before the first audit; the audit's own numbers
  once it is ready; the state still parses; kept while the same URL is audited again and when that fails.
- **Scenario: tab-summary-kept-in-background** — another tab is activated: the first keeps its summary
  and nothing is extracted for it.
- **Scenario: tab-summary-cleared-by-navigation** — another URL clears it (a new document or a route
  change, in the foreground and the background), and going back does not bring it back.
- **Scenario: tab-summary-late-run-dropped** — an audit still being analysed when the page moves to
  another URL and back, in the foreground or the background, gives no summary and stores none.
- **Scenario: tab-queued-audit-holds-for-a-fragment** — an audit waiting for the last page's to end is
  neither repeated nor given more time by a fragment-only change.
- **Scenario: tab-summary-cleared-by-a-lost-page** — a failed load and a crash clear it, and loading the
  same page again shows none until it is audited; a dropped navigation keeps it.
- **Scenario: tab-summary-kept-for-a-fragment** — a fragment-only change keeps it and hands it over
  for the new URL without an audit.
- **Scenario: tab-summary-handed-to-the-session** — each ready audit hands the page's URL and summary
  to the session sink; a location tab hands over nothing.

## IPC (`packages/ipc-contract/src/__tests__/browser-router.test.ts`, `polish-router.test.ts`)
- **Scenario: audit-summary-on-the-wire** — `browser.watch` and `history.jumpBackIn` pass a summary
  through to the chrome; a summary with anything more in it, or a count that is not one, never leaves
  main. Both stay behind `enforceSender` (`browser-procedures-reject-foreign-sender-first`,
  `polish-router-guards-and-validates`).
