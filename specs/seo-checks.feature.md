# Feature: link status, sitemap and hreflang reciprocity checks

Spec: `specs/seo-checks.spec.ts` (`LINK_CHECK_LIMITS`, `CHECK_FETCH_OUTCOMES`, `HEAD_FALLBACK_STATUSES`,
`LINK_STATUS_KINDS`, `LINK_BROKEN_REASONS`, `LINK_SKIP_REASONS`, `LINK_ROBOTS_AGENT`, `CHECK_RUN_STATUSES`,
`CHECKS_PUSH_INTERVAL_MS`, `MAX_PENDING_CHECK_WATCHES`, `SITEMAP_NAMESPACE`, `SITEMAP_LIMITS`,
`SITEMAP_ERROR_KINDS`, `SITEMAP_INVALID_ERRORS`, `LASTMOD_FUTURE_SLACK_MS`, `HREFLANG_CHECK_LIMITS`,
`RECIPROCITY_STATUSES`, `NO_RETURN_STATUSES`, `CHECKS_VISIBILITY_NOTICE`, `CHECKS_ANALYSIS_TIMEOUT_MS`,
`CHECKS_RULE_SPECS`), `specs/seo-checks.schema.ts` (`ChecksJobSchema`, `ChecksContextSchema`, the
`checks.*` inputs), `specs/seo-snapshot.spec.ts` (`PageContext.checks`), `specs/seo-sidebar.spec.ts`
(`HIGHLIGHT_MODES`: `broken`) and `specs/seo-indexability.spec.ts` (`HREFLANG_RECIPROCITY_CHECKED`).
Phase 2.5 Task 7; review focus `link-checks-are-bounded`. Each line maps to one named test.

## Decisions
- **Every check is the user's.** Nothing is fetched until "Check links", "Check sitemaps" or "Check
  return links" is pressed (or its command-palette action runs), for the active tab's ready audit.
  The links come from main's own audit of the tab, never from the chrome.
- **One door to the network.** Every request goes through `CheckFetch` (`main/seo/checks-fetch.ts`),
  a thin mapping onto the shared bounded fetcher (`seo/fetcher.ts`, `fetcher.spec.ts`) and its rules
  (browse session, `credentials: 'omit'`, no session cookies, no referrer, `no-store`, `http(s)` only,
  manual redirects each checked before they are followed, at most 5, never to a private host unless
  the page is on one, a body cap, one deadline). The checks use the fetcher's `checks` lane, per-origin
  queues of their own (`CHECKS_FETCHER_LIMITS`: 2 at once, 250 ms apart), so an audit's robots.txt and
  served HTML never wait behind a link check. The fetcher's outcomes map onto `CHECK_FETCH_OUTCOMES`
  (`busy`, a full queue, is `unreachable`). The `User-Agent` is frost's own, or the tab's render
  profile's (printable ASCII only).
- **Bounded by construction** (`link-checks-are-bounded`). At most `maxLinks` (500) unique targets per
  run; per origin 2 in flight and 250 ms between starts; 6 in flight in all; 10 s per link. A private
  host (the shared check in `specs/private-address.spec.ts`: every reserved range and name suffix, and
  names that resolve to a private address before each hop) is never asked from a public page, nor
  followed to by a redirect.
- **HEAD, then GET.** HEAD first; a 405 or 501 means the server does not do HEAD: the link is asked
  again with GET, its body read to 16 KB and the connection aborted, and every later link to that
  origin goes straight to GET.
- **Same-origin links robots.txt disallows (for Googlebot) are reported `blocked`, not fetched.** The
  page origin's robots.txt comes from main's cache; it is matched in the worker. Only a fetched file
  blocks: an unavailable robots.txt allows everything.
- **Results stream, and are cached.** Progress is pushed at most every 200 ms (a version that wakes the
  `checks.watch` long-poll); definite HTTP answers are cached per URL for the session (Clear Browsing
  Data forgets them). A new document, an in-page move to another URL or a closed tab cancels the
  tab's runs and aborts their requests; Stop ends a run and keeps what it found.
- **Servers' answers are parsed in a worker.** Sitemaps, alternates' heads and robots.txt matches run
  in a `worker_threads` worker of the checks' own (the analysis bundle, `CHECKS_ANALYSIS_TIMEOUT_MS`),
  so a 50 MB sitemap never holds an audit back. Sitemaps are read with `saxes` (ISC, a streaming,
  non-validating XML parser): any `<!DOCTYPE>` stops the parse (`dtd-refused`), so no DTD is read and
  no entity is defined or expanded (no XXE, no billion laughs); an undefined entity is `malformed`.
  gzip (by its magic bytes) is inflated up to 50 MB and then stopped (`too-large`); a download is read
  to 50 MB; a `Content-Encoding: gzip` answer is inflated by Chromium as it streams and capped the same.
- **Sitemaps.** robots.txt's `Sitemap:` lines (at most 10), else `/sitemap.xml`. Indexes are followed to
  depth 2, at most 20 files and 50,000 URLs per run. Reported: files read, URL count, errors, whether
  the page is listed, `lastmod` that is not a W3C Datetime or is more than a day in the future.
- **hreflang reciprocity.** Each distinct alternate other than the page (at most 20) is fetched (1 MiB,
  10 s); the worker reads its head's `<link rel="alternate" hreflang>` (stopping where the head ends)
  and its `Link` header, and says whether it lists this page (its URL or canonical) back with one of
  the values the page gives itself. The head's `href`s resolve against the document's base (the
  head's first `<base href>`, itself resolved against the alternate's URL; one that does not parse
  is ignored, one with another scheme is kept as a browser keeps it), the `Link` header's against
  the alternate's URL.
- **Visible to the sites.** Every surface shows `CHECKS_VISIBILITY_NOTICE`.
- **Rules score only finished runs** (`done`, or `stopped`). A finished run re-scores the audit (the
  active tab at once, keeping its audit on screen).

## Classification (`packages/seo-core/src/__tests__/checks.test.ts`)
- `link-target-key` — a target is its `href` without its fragment; a non-`http(s)` one has none.
- `link-classification` — 2xx ok / redirect, 4xx–5xx broken, no answer broken with why, a private redirect skipped, an abort no result.
- `head-fallback-statuses` — 405 and 501 ask again with GET; other statuses do not.
- `lastmod-w3c-datetime` — the six W3C Datetime forms pass; other forms and impossible dates are invalid.
- `lastmod-future` — later than a day from now is in the future; time zones count.
- `head-hreflang-bounded-read` — `<link rel=alternate hreflang>` in the head only: comments, raw text and the body are skipped; capped. The head's first `<base>` with an `href` is read too (later ones and those outside the head are not), also past the link cap.
- `hreflang-targets-capped` — distinct alternates other than the page, at most 20, and the page's own values.
- `hreflang-reciprocity` — reciprocal, wrong language, missing return; the canonical counts as the page.
- `checks-context-of-finished-runs` — only done or stopped runs count; broken and internal redirects summarised.
- `audit-knows-which-run-its-findings-are-from` — the audit says when each check it scored began (`checkRuns`), `null` where none has finished: a panel can tell its findings from those of the check running now.

## Rules (one named test per rule; an unchecked page passes all → `checks-rules-pass-unchecked`)
- `links-broken` · `links-internal-redirect` · `sitemap-page-not-listed` · `sitemap-unreachable` · `hreflang-no-return-link`

## Scheduler (`apps/desktop/src/main/seo/__tests__/checks-scheduler.test.ts`)
- `link-checks-are-bounded` — at most 2 in flight per origin and 6 in all, 250 ms between starts per origin; an abort starts nothing more and settles once the running ones have.
- `scheduler-survives-throwing-tasks` — a task that throws counts as done.

## Fetcher (`apps/desktop/src/main/seo/__tests__/checks-fetch.test.ts`)
- `check-fetch-outcomes-map` — every check outcome is one of the shared fetcher's.
- `check-fetch-follows-checked-redirects` — at most `maxRedirects`, each resolved and checked; `no-location` and non-`http(s)` stop it.
- `check-fetch-refuses-private-redirects` — a redirect to (or a target on) a private host is not requested unless the page is on one.
- `check-fetch-caps-body` — GET reads up to `maxBytes`, then cancels; HEAD reads nothing.
- `check-fetch-deadline-and-abort` — a hop that never answers times out; an abort answers `aborted`.
- `check-fetch-sends-method-agent-and-reads-headers` — the method and a printable user agent reach the hop; every `Link` header is read, past the fetcher's default header cap.
- `check-fetch-uses-the-given-fetcher` — every request goes through the fetcher it is given (main's `checks` lane) with the page and caps; a full queue (`busy`) is `unreachable`.
- The lanes themselves: `audit-never-waits-behind-a-link-check` in `fetcher.test.ts` (`seo-javascript.feature.md`, Bounded fetcher).

## Link checks (`apps/desktop/src/main/seo/__tests__/checks-links.test.ts`)
- `link-plan-dedupes-and-skips` — each target once, non-`http(s)` and private ones skipped, past 500 over the cap.
- `link-plan-private-page` — a private page's private links are checked.
- `head-get-fallback` — HEAD 405 → GET with a 16 KB body cap; the origin then goes straight to GET.
  HEAD 403 or 404 → GET too, the GET trusted, the origin not remembered (Phase 2.5 Task 2 review).

## Worker parsing (`apps/desktop/src/main/seo/__tests__/checks-analyse.test.ts`)
- `sitemap-urlset-listed` — URLs counted, the page found (fragment aside), `lastmod` problems counted.
- `sitemap-index-children` — an index's `<sitemap>` locations, at most 20.
- `sitemap-index-counts-what-it-left-out` — an index's entries past 20 different ones, or with no address frost
  can read, are counted.
- `sitemap-dtd-refused` — a DOCTYPE stops the parse.
- `sitemap-entity-bomb` — a billion-laughs file is refused, and an undefined entity is malformed, quickly.
- `sitemap-depth-capped` — 40,000 nested elements stop past `maxXmlDepth` (16), fast (`malformed`).
- `sitemap-listed-by-canonical-and-root` — the canonical matches; the root with or without its slash
  is one URL, other paths keep theirs.
- `sitemap-gzip-bomb-capped` — gzip is inflated to 50 MB at most, then `too-large`.
- `sitemap-wrong-namespace` — another namespace is an error; another root is not a sitemap; broken XML is malformed.
- `sitemap-url-budget` — past the run's budget it stops with `too-many-urls`.
- `alternate-return-links` — head and `Link` header annotations, resolved against the alternate.
- `alternate-base-href` — the head's annotations resolve against the alternate's `<base href>` (relative
  bases against the alternate's URL; one that does not parse falls back to that URL, one with another
  scheme leaves relative `href`s with no `http(s)` target); the `Link` header's never do.
- `robots-job-blocks-and-lists-sitemaps` — Googlebot's verdict per URL; only a fetched file blocks.
- `robots-job-says-what-it-left-out` — `Sitemap:` lines past the tenth or with no address frost can read are
  counted, the ones with an address by address, and a robots.txt that could not be fetched, or was cut, is not read whole (one
  that is not there, 404 or 410, is; one that was refused is not: `robots-job-refused-is-not-read`).
- `checks-job-validated` — anything not a `ChecksJobSchema` job is `invalid-job`.

## Runs (`apps/desktop/src/main/seo/__tests__/checks.test.ts`)
- `checks-need-active-ready-tab` — no run without the active tab's ready audit of its URL.
- `checks-need-the-audit-of-this-document` — after a reload of the same address the last document's audit starts no
  check (its links, sitemap canonical and alternates may differ); nor does an audit that names no document.
- `checks-tab-as-main-reads-it` — `checksTabOf`: no tab for an empty or closed one; a loading page's audit is
  pending and a crashed one's unavailable, so neither starts a check.
- `link-run-streams-results` — results arrive in link order; the state's version wakes `watch`.
- `link-run-robots-blocked` — disallowed same-origin links are `blocked` and not fetched.
- `link-run-cached` — a later document's run reuses definite answers, per URL and user agent;
  "Check again" on the same page asks afresh.
- `link-run-again-checks-the-current-links` — "Check again" checks the links of the audit shown now,
  not those of the page's first run (a page may change its links without a new document or URL).
- `link-run-temporary-not-cached` — 429 and 503 are `temporary`: never cached, never broken.
- `clear-browsing-data-cancels-checks` — Clear Browsing Data cancels running checks (their requests aborted).
- `sitemap-listed-unknown-when-incomplete` — a failed file or a cap hit leaves "listed" unknown
  (`null`, "Couldn’t check every sitemap") unless the page was found; `sitemap-page-not-listed` then passes.
- `sitemap-sources-left-out-leave-listing-unknown` — eleven declared, the page only in the eleventh: `omitted` 1 and
  "listed" unknown, so `sitemap-page-not-listed` does not fail; the same for an index's entry with no usable address.
- `sitemap-left-out-and-reached-later` — eleven declared, the first an index naming the eleventh: all eleven are read, so none is
  `omitted` and "listed" is known. What is left out with no address to know it by (`unidentified`) may be one that was read.
- `sitemap-left-out-by-a-cap-is-counted` — sitemaps still queued when the URL budget ends, and errors past the ones kept, are `omitted`.
- `sitemap-robots-unread-leaves-listing-unknown` — robots.txt that timed out, was refused, could not be asked or was cut may name
  other sitemaps: `/sitemap.xml` is still tried, and a page not in it is not known to be missing.
- `sitemap-url-cap-publishes-incomplete` — the URL budget spent with a file still queued: that file is
  `too-many-urls` and "listed" unknown, not "not listed" (the state is published before the run ends).
- `sitemap-stop-leaves-listing-unknown` — Stop with files unread leaves "listed" unknown (incomplete).
- `sitemap-stop-before-robots-is-incomplete` — a run starts incomplete with robots.txt unread, so one stopped before robots.txt answers says so.
- `sitemap-matches-the-canonical` — the page's effective canonical counts as the page.
- `sitemap-run-byte-budget` — at most `maxRunBytes` downloaded per run; the rest `over-budget`.
- `sitemap-long-page-url-cannot-run` — a page URL past 2,048 characters fails the run, nothing requested.
- `link-run-total-cap` — 600 targets: 500 fetched, 100 over the cap (`link-checks-are-bounded`).
- `link-run-private-refused` — a public page's links to 127.0.0.1 are never fetched (`link-checks-are-bounded`).
- `checks-cancel-on-navigation` — a new document or another in-page URL cancels and aborts every request (`link-checks-are-bounded`).
- `checks-stop-keeps-results` — Stop keeps what was found and re-scores.
- `sitemap-plan-is-one` (`packages/seo-core/src/__tests__/checks.test.ts`) — which sitemaps of robots.txt a check reads is
  one function (`sitemapPlan`), for the run and for the words that say what it will do: each address frost can read once
  (`http(s)`, at most 2,048 characters, without its fragment), the first ten of those.
- `sitemap-run-follows-index` — robots.txt's sitemaps, an index to depth 2, listed or not, too deep reported.
- `sitemap-run-fallback-and-errors` — no Sitemap line: `/sitemap.xml`; when it is not there it is
  `not-found` (information, not `sitemap-unreachable`).
- `sitemap-guessed-and-not-read-whole` — a guessed `/sitemap.xml` that breaks off, or in which the budget ends, is a
  sitemap not read whole: its error stays, the run is incomplete and "listed" unknown (or listed, when the page was
  seen). One that times out, cannot be reached or answers an error other than 404 and 410 is not known to be missing.
  "No sitemap" is for one that is gone, or has another page in its place, read to its end: one over the size limit or
  the run's budget stays that, whatever type it was sent as. None of it fails `sitemap-unreachable`,
  which is for sitemaps the site names.
- `hreflang-run-statuses` — reciprocal, missing return, unreachable, private skipped.
- `checks-context-and-broken` — `contextFor` only for the same document and URL; the broken highlight's targets.

## Router (`packages/ipc-contract/src/__tests__/checks-router.test.ts`)
- `checks-procedures-enforce-sender` — every `checks.*` procedure rejects a foreign sender before the service.
- `checks-inputs-validated` — the page a check is for (`page-ref.feature.md`), tab ids, versions and check kinds are validated; extra keys refused.
- `checks-without-service-fail-closed` — no service: a masked internal error.
- `checks-watch-long-polls` — answers at once when newer, else on the next push.

## Panels (surface polish 7)
- The Links panel's check is one bar under the table: its heading is the count not checked, the
  progress, or the run's result; beside it one button, Check links, Stop or Check again, that keeps the
  keyboard focus while it changes; the visibility notice under both, always. After a run: a count per
  outcome, "Broken only", and the check's own issues.
- A heading counts the links a server was asked for: "Checked 3 of 4 links" when one was skipped or is
  blocked by robots.txt, "No links checked" when all were, or when the run had none: a run does not know whether the
  page has links that were not read. Why "Broken only" does nothing says how far that is
  known ("No broken links so far", "among the 3 checked"); links found broken that the other filters leave out are
  "No broken links match these filters", never none.
- Sitemaps and return links say what was read: files read of those tried; URLs and `lastmod` "so far" or "in
  what was read" until every sitemap was read whole, and nothing counted while none was; how many sitemaps were
  named and not read, and how many declarations were skipped that cannot be told from the ones read; robots.txt not read. A file
  read to its end is read, valid or not (its row says what is wrong with it), and one that broke off is read in part: what it
  gave is counted "in what was read", never "No file read". A run that failed, was stopped or was cancelled says so. A `Sitemap:` line frost
  cannot follow (`ftp:`) is a line, not none: the step says robots.txt names one but not at an address frost can
  read, and the files read say "no usable Sitemap line: tried /sitemap.xml".
- Return links are counted by outcome ("Of 3 alternates, 1 links back, 1 links back with another language, 1 was
  not checked."): only a link back in the page's own language is one, and what was not asked is never "checked".
- **Whose answer it is.** A check's findings come from the run the audit scored (`checkRuns`). While another
  run shows (running, failed, or not scored yet) they are under "From the check before this one", and the closed
  Language alternatives row leaves them out.
- **Not answered is not idle.** Until main has answered for the tab (each time a panel opens), its checks are loading, not "Not
  checked": the path's step and a link's destination say "Loading…", the heading "Loading the link check…", and nothing is said
  aloud. A "Broken only" that was on stays on and lists nothing yet. What main then says of a run that began or ended before is shown, not
  said again (`checks-loading-is-not-idle`, `checks-watch-hook.test.ts`).
- **Said once.** Each check has one live line: that it began, then its result. It is cleared, unsaid, as soon as what it said is
  no longer so (`said-is-cleared-when-out-of-date`). Progress and rows that come
  and go while it runs are not announced; what a filter leaves is, when the reader changes the filter.
- **One text.** What a live line says of a run's state or result is what the panel shows of it, from the same
  function.
- A link's destination is in its row: the status and why in words with a mark, "Checking…" while its
  run goes on, else "Not checked" (after a stop, for the ones not reached, too).
- The sitemap check is a step on Indexability's path (`seo-indexability.feature.md`, Panel): what it will
  read (robots.txt's sitemaps, else /sitemap.xml), the notice, then its button; after a run the step says
  "Page is listed", "Page is not listed" or "Couldn’t check every sitemap" over the files read.

## Panels and palette (`apps/desktop/src/renderer/__tests__/checks-view.test.ts`, `checks-palette.test.ts`)
- `checks-start-waits-for-this-documents-audit` (`checks-start.test.ts`) — until the sheet has the audit of the document
  the tab shows, each start button is `aria-disabled` (it keeps focus), says why and does nothing.
- `checks-button-keeps-focus-through-a-run` — each check's Start and Stop are one button, the same element from start
  through running to stopped or done, so keyboard focus stays on it; only Start waits for the audit.
- `checks-view-labels` — status chips, tones and run summaries.
- `check-summaries-count-what-was-asked` — skipped and blocked links are not "checked"; the broken-only reason per state.
- `sitemap-facts-say-what-was-read` — per state: files read of those tried, URLs, `lastmod`, what was left out, robots.txt unread.
- `sitemap-check-is-said-as-it-shows`, `checks-are-said-as-they-show` (`seo-page-panels.test.ts`) — the live line has the words on the path and under it, in every state.
- `return-links-say-each-outcome` — each of the five outcomes, alone and counted.
- `return-links-line-says-why-none` — "No alternate other than this page to check" only when the run ended and the page's annotations were all read.
- `findings-know-their-check` (also `seo-page-panels.test.ts`, `checks-findings-from-the-run-before`) — a finding of a run other than the one shown is labelled.
- `checks-say-their-result-once` (`seo-page-panels.test.ts`) — start and result are announced, progress is not.
- `check-buttons-keep-the-focus` (`seo-page-panels.test.ts`) — Check sitemaps and Check return links are each one button that starts, stops and checks again.
- `checks-view-result-index` — a row finds its result by target.
- `palette-checks-actions` — Check links / sitemaps / hreflang open their panel and start; Stop only while running.
- `checks-view-forgets-unwatched-tab` — a forgotten tab's last state is gone; other tabs keep theirs.
- `checks-watch-forgets-on-unmount` (`checks-watch-hook.test.ts`) — when a tab's watch ends its last state is forgotten, so a run that ends unseen never leaves Stop offered; with no panel watching, the palette does not offer Stop (the panel's Stop is a click away).

## Highlight (`apps/desktop/src/main/seo/__tests__/checks-highlight.test.ts`)
- `highlight-broken-mode` — `broken` outlines only the listed targets (fragment aside).

## End to end (`apps/desktop/e2e/seo-checks.e2e.ts`)
- `link-check-statuses-e2e` — OK, redirect, 404 and HEAD-405-then-GET links show their statuses; Broken only; broken highlight draws.
- `link-check-private-refused-e2e` — a public-looking page's links to 127.0.0.1, and to a public
  name that resolves to it, are skipped and never requested.
- `sitemap-index-e2e` — an index → sitemaps → listed, and not listed for another page.
- `sitemap-gzip-bomb-e2e` — a gzip bomb sitemap stays bounded (too large) and the app keeps working.
- `hreflang-reciprocity-e2e` — a reciprocal and a non-reciprocal alternate.
- `checks-send-no-cookies-e2e` — the page's cookie is never sent with a check's requests.
- `link-check-cancel-on-navigation-e2e` — navigating mid-run cancels it: no more requests.
