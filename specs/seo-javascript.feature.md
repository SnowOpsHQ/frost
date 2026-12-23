# Feature: Served HTML vs the rendered DOM

Spec: `specs/fetcher.spec.ts` (the bounded fetcher: `FETCHER_LIMITS`, `FETCH_OUTCOMES`, the request
and result types), `specs/seo-javascript.spec.ts` (`SERVED_FETCH_LIMITS`, `SERVED_PARSE_LIMITS`, the
unavailable reasons, `JAVASCRIPT_STATES`, `JS_FIELDS`, `WORD_COUNT_TOLERANCE`, `JS_DIFF_LIMITS`,
`JS_VERDICT_THRESHOLDS`, `JAVASCRIPT_RULE_SPECS`), `specs/seo-javascript.schema.ts` (the served
snapshot, `ServedStateSchema`, `javascript.refetchServed`'s input), `specs/seo-rules.spec.ts` (the
`javascript` category) and `specs/seo-sidebar.spec.ts` (`SEO_PANELS`). Phase 2.5 Task 2; review focus
`served-html-is-bounded`. Each line maps to one named test.

## Decisions
- **One bounded fetcher, extracted from robots.txt's.** `apps/desktop/src/main/seo/fetcher.ts`
  (`createBoundedFetcher`, `netHop`, `isPrivateHost`) holds the rules every request on the user's
  behalf follows (`fetcher.spec.ts`). Main runs it in two lanes (`fetcher.spec.ts`, Lanes):
  robots.txt and the served HTML share the `audit` lane's per-origin queues, and Task 7's checks
  have a `checks` lane of their own, so an audit never waits behind a link check. robots.txt keeps its own cache and outcomes on
  top (`robots-fetch.ts`); its behaviour and tests are unchanged. The per-call deadline counts from the
  call (queue wait included), so a context input always settles within its own deadline.
- **A later input of the audit.** The served HTML is the `served` input of the page's context
  (`context-source.ts`): `pending` at first, analysed again when it settles. It is kept per tab
  document, URL (without its fragment) and user agent: a new document (`did-navigate`, reloads
  included) or Clear Browsing Data drops it, and "Fetch again" drops it for the tab's URL.
  `CONTEXT_TIMEOUT_MS` grows to cover the 10 s fetch and its parse.
- **The user agent is the tab's.** The tab's render profile user agent when it has one in effect
  (not `failed`); otherwise none is set, so the browse session sends frost's own.
- **Parsed in the worker, as its own job.** Main hands the bytes to the analysis worker as a `served`
  job (same queue and `ANALYSIS_TIMEOUT_MS` as audits): decoded there, parsed with `parse5` (MIT,
  scripting enabled, like the browser that rendered the page), bounded by a counting tree adapter
  (`maxNodes`, `maxDepth`). A parse that times out or fails makes only the comparison unavailable;
  the audit itself is never affected. The served state is validated again with the audit, on its own
  (an invalid one is `unavailable` / `invalid`).
- **The same reading, minus layout.** The served snapshot reads every field the extractor reads that
  needs no layout, with the same normalising and caps: titles, meta descriptions, robots metas (bot
  ones too), canonicals, `og:url`, lang, viewport, headings (all of them: there is no visibility
  check), links (resolved against `<base href>`, with rel, anchor text and kind), images (`src`,
  `alt`), JSON-LD blocks, head hreflang, and the body's word count (`Intl.Segmenter`, outside
  `script`, `style`, `noscript`, `template`, `svg`, `math`, `iframe`, `object` and `[hidden]`, as the
  extractor; CSS-hidden text counts in the served HTML only). `<noscript>` content is parsed as a
  fragment and reported apart (count, words, links).
- **Comparison in seo-core.** `javascriptReport` (in `runAudit`, so in the worker) compares field by
  field (`JS_FIELDS`), diffs links (set of resolved http(s) URLs), headings (level and text) and
  JSON-LD blocks (their JSON), and gives the verdict (`JS_VERDICT_THRESHOLDS`). Each
  field and list says whether each side was read to its end (`servedWhole`, `renderedWhole`). A
  difference that was seen stands, also when a side was read in part (a parse cap, the 5 MB cut, a list
  at its limit): another title, a link the served page is known not to have. What only may differ is `unknown`,
  never "the same", and the verdict is what is proven: `null` when nothing is, and only `identical` or
  `independent` when all it reads was read (`verdictWhole`). Whether a value was cut is the capture's own mark on
  it (`seo-rules.feature.md`, What was read), never its length: served HTML that ends inside `<title>Halfway</title>`
  has an unfinished title, which is not another one. Served HTML that ends before anything of its body may lack a
  `<base href>`, so a relative canonical or alternate there is no proven difference; one with a scheme is.
- **A rail panel, "JavaScript"** (last), with its own `javascript` category, so On-Page does not
  repeat its rules. "Fetch again" is `javascript.refetchServed` (`enforceSender`-first, for the page shown: `page-ref.feature.md`); the palette
  gets "Open JavaScript panel" and "Fetch served HTML again".
- **Panel** (surface polish 7). The number of fields that match, directly over what that means for
  crawlers (`JS_CRAWLER_NOTE`) and, when the served HTML was read in part, that; the issues; then every
  compared field on a line with its value and a match mark, the ones that differ first, with both sides
  and how. "All" and "Different" count and filter them. Then what JavaScript added or removed, and one
  row for the request: status, size and time at rest; opened, who it was fetched as, who answered, the
  redirects, that the site can see it, and "Fetch again without cookies".
- **What was seen to differ stands; a match needs both sides whole** (`JS_FIELD_STATUSES`). A difference is shown as one
  whatever else was not read. A field that is `unknown` never has a match mark: "Not read in full" with both sides, or one
  line with an empty mark when they read the same, and the count says how many ("12 of 14 fields match, 2 not read in
  full"). A side that was not read is "Not read", not "Not set"; a value that was cut says "Read in part"; a count of
  a side not read to its end is the least it has ("1,000+"). A list one side of which was not read to its end says so
  under its differences, and also when none is known.
- **Both totals.** A count shows zero as 0. Words that match within the tolerance show both numbers; Links also
  how many different web addresses each side has ("1,000+" when not every address was read, also when the links were counted); a list compared on less than its total says on how many.
- **Sites can see it.** The panel says so (`FETCH_DISCLOSURE`): frost requests each audited page a
  second time, with no cookies, and with the user agent named above.

## Review fixes (Phase 2.5 Task 2 review)
- **One private-address check** (`specs/private-address.spec.ts`), shared by the bounded fetcher and
  the palette's "Open in": every reserved IPv4 / IPv6 range (carrier-grade NAT `100.64.0.0/10`
  included), IPv4-in-IPv6 forms by their IPv4 address, local-only names, trailing dots.
- **Names are resolved before each hop** on the browse session (`netResolver`): any private address
  refuses the hop unless the page is on a private host. The rebinding window between check and
  connection, and proxies, are documented gaps (`fetcher.spec.ts`). The e2e seam
  (`--frost-e2e-public-hosts`, unpackaged only, refused by packaged builds) exempts the loopback test
  sites' names.
- **Redirected served HTML** (a login page for a fetch without cookies) is `unavailable` /
  `redirected` with where it ended; nothing is compared.
- **Hidden headings** are kept apart by the extractor (`hiddenHeadings`, at most
  `maxHiddenHeadings`) and compared with the served HTML's headings, so a CSS-hidden `<h1>` does not
  make a static page JavaScript-dependent; H1s and canonicals compare as sets.
- **The served parse** keeps at most `maxAttributes` attributes a tag (in the tokenizer), counts
  `<template>` contents from the template's depth, follows a JavaScript-off profile
  (`scriptingEnabled: false`), and runs in a worker of its own with `SERVED_PARSE_LIMITS.timeoutMs`.
- **In-flight served fetches are aborted** on navigation, Fetch again and Clear Browsing Data; Fetch
  again only acts on the active tab.

## Bounded fetcher (`fetcher.test.ts`)
- **Scenario: private-address-ranges** — every IPv4 block at both ends, as a host and in mapped,
  compatible, NAT64 and 6to4 forms; carrier-grade NAT, broadcast, documentation and the IPv6 ranges;
  every local-only suffix with trailing dots; public neighbours stay public.
- **Scenario: fetcher-resolves-names-before-each-hop** — public → public → `http://10.0.0.1/` is
  refused at the third hop; a public name resolving to `100.64/10` or `fd00::/8`, or a redirect to
  one, is refused unrequested; an unresolvable name is `unreachable`; literals are not resolved; a
  private page is not checked; resolution counts against the deadline.
- **Scenario: net-resolver-and-e2e-seam** — `netResolver` reads `session.resolveHost`'s endpoints;
  the seam exempts only the names it lists; packaged builds refuse its switch.
- **Scenario: fetcher-refuses-non-web** — `file:`, `data:`, `ftp:`, `javascript:` and unparsable URLs
  are `not-web` and never requested.
- **Scenario: fetcher-follows-bounded-redirects** — redirects are followed one hop at a time up to
  `maxRedirects` (another origin allowed), each in `chain`; one more is `too-many-redirects`; a bad
  `Location` is `bad-redirect`, none `no-location`, never requested.
- **Scenario: fetcher-refuses-private-unless-page-private** — a private first URL is
  `private-address` and a private hop `private-redirect` for a public page, never requested; both
  are allowed for a page on a private host.
- **Scenario: fetcher-caps-body-and-time** — the body is read up to `maxBytes` (`truncated`, the
  request cancelled); one deadline from the call ends a hop or body that never settles (`timeout`)
  and aborts the hop's signal.
- **Scenario: fetcher-reads-body-by-status** — `readBody` decides per status; `HEAD` never reads a
  body; only the `keepHeaders` headers are kept, lowercased and cut.
- **Scenario: fetcher-rate-limits-per-origin** — at most `perOriginConcurrency` run at once per
  origin, a start waits `perOriginIntervalMs` after the previous one there, other origins do not
  wait; the first request to an idle origin starts in the same tick.
- **Scenario: fetcher-queue-is-bounded** — past `maxQueuedPerOrigin` waiting, a request is `busy`
  and never requested; a caller's abort while queued or running is `aborted`.
- **Scenario: net-hop-sends-user-agent-and-no-cookies** — `netHop` asks `net.request` with the browse
  session, `credentials: 'omit'`, no session cookies, manual redirects, no cache and no referrer, and
  sets `User-Agent` / `Accept` only when given; it reports the response headers.
- **Scenario: fetcher-separates-repeated-headers** (Phase 3 Task 5 review) — by default repeated
  values are joined with `, ` as before; a `separateHeaders` name keeps them apart with `\n`, from
  the hop's raw header list (`netHop` passes Electron's `rawHeaders`) or an array value, a CR or LF
  inside a value never splitting it; only kept headers, cut to `maxHeaderChars`.
- **Scenario: robots-shares-the-fetcher** — robots.txt through a shared fetcher uses its queue (the
  Phase 2 robots tests in `indexability.test.ts` pass unchanged).
- **Scenario: checks-lane-limits** — the `checks` lane keeps the link check's per-origin concurrency
  and rate limit; the `audit` lane keeps `FETCHER_LIMITS` (`fetcher.spec.ts`, Lanes).
- **Scenario: audit-never-waits-behind-a-link-check** — while a 500-link check holds every slot of the
  page's origin in the `checks` lane, that origin's robots.txt and served HTML start at once in the
  `audit` lane; on one shared queue robots.txt would wait.

## Fetching (`served.test.ts`)
- **Scenario: served-fetch-request** — the page's URL without its fragment, `GET`, cookies off
  (through the fetcher), the `Accept` of `SERVED_ACCEPT`, `maxBytes` and `timeoutMs` of
  `SERVED_FETCH_LIMITS`, the user agent given (or none), body read only for a 2xx.
- **Scenario: served-is-cached-per-document** — one fetch per tab document, URL and user agent; another
  user agent or URL fetches again; `forget` (a new document), `drop` (Fetch again) and `clear` (Clear
  Browsing Data) fetch again; at most `maxCachedPerTab` per tab.
- **Scenario: served-never-fetches-non-web** — a non-`http(s)` page is `not-fetched`, nothing requested.
- **Scenario: served-redirected-elsewhere** — a fetch that ends at another URL (fragment aside) is
  `redirected`, with the final URL, and is not parsed.
- **Scenario: served-long-url-is-not-a-redirect** — a page whose URL is longer than `maxUrlChars`
  and answers without a redirect is that page (the fetcher's cut `finalUrl` is not a redirect).
- **Scenario: served-aborted-on-navigation** — `forget`, `drop` and `clear` abort the tab's fetches
  in flight, and only those.
- **Scenario: served-scripting-follows-the-profile** — scripting off is a key of its own and is
  parsed with `scriptingEnabled: false` (`<noscript>` content is markup then).
- **Scenario: served-states-of-failures** — a non-2xx is `http-status` (with the status), a non-HTML
  type `not-html`, each fetch failure its own reason, a parse failure or timeout `parse-failed` /
  `parse-timeout`; a ready state carries the fetch facts and validates (`ServedStateSchema`).

- **Scenario: served-source-decoded-in-worker-and-capped** — the parse answers the decoded text as
  `sourceText` (the same decoding: a meta charset honoured), cut at `SERVED_SOURCE_MAX_CHARS`
  (`sourceTruncated`); main keeps it beside the ready state (never in it) and answers it with
  `truncated` when the fetched bytes were cut; a source that is not a capped string is not kept.
- **Scenario: served-source-kept-for-four-documents** — sources are kept for the `SERVED_SOURCE_KEEP`
  most recently parsed documents over all tabs; an older one, and one dropped by Fetch again,
  `forget` or `clear`, is gone while the served state stays as it was. Each answer has its own
  serial (`ref`; a fetch again is a new one), and `forget` bumps the tab document's generation.

## Parsing (`served-parse.test.ts`)
- **Scenario: served-parse-reads-fields** — every field of the served snapshot is read as the
  extractor reads it (titles, descriptions, robots metas with bot names, canonicals, `og:url`, lang,
  viewport, headings, links with kind and anchor text fallbacks, `<base href>`, images, JSON-LD,
  head hreflang) and the snapshot validates (`ServedSnapshotSchema`).
- **Scenario: served-parse-word-count** — words in the body outside the skipped subtrees and
  `[hidden]`, counted with `Intl.Segmenter` (CJK too); `<noscript>` content is counted apart, with its
  links.
- **Scenario: served-parse-decodes** — a BOM, the header charset, a meta charset in the first
  `prescanBytes`, else UTF-8; an unknown label is UTF-8.
- **Scenario: served-html-is-bounded** — a document past `maxNodes` or `maxDepth` (100,000 nested
  `<div>`s, a flood of elements) stops at the cap, `partial`, within the parse time budget
  (`ANALYSIS_TIMEOUT_MS`, the fastest of three runs); garbage
  bytes and a non-web URL never throw.
- **Scenario: served-parse-attribute-bomb** — a tag with 300,000 attributes parses in well under a
  second, keeping the first `maxAttributes`.
- **Scenario: served-parse-template-depth** — nesting inside `<template>` counts from the template's
  depth.
- **Scenario: served-parse-runs-in-the-worker** — the analyzer's `served` job posts to the worker and
  maps its timeout to `parse-timeout` (`analysis.test.ts`).
- **Scenario: served-state-validated-on-its-own** — an invalid served state in the context makes the
  comparison `unavailable` / `invalid`, and the audit still runs (`analysis.test.ts`).

## Comparison and rules (`packages/seo-core/src/__tests__/javascript.test.ts`)
- **Scenario: js-report-states** — no served state is `unavailable` / `not-fetched`; `pending`,
  `unavailable` (with its reason and status) pass through; the same page is `identical`.
- **Scenario: js-diff-fields** — each `JS_FIELDS` field is `same`, `changed`, `only-served` or
  `only-rendered`; robots and hreflang compare as sets; word counts within `WORD_COUNT_TOLERANCE` are
  the same.
- **Scenario: js-diff-lists** — links added and removed (by URL, as a set, http(s) only), headings
  and JSON-LD blocks (by JSON, so formatting does not count) with counts, capped at `maxListItems`
  with totals.
- **Scenario: js-says-which-sides-were-read-whole** — `servedWhole` and `renderedWhole` of each field and list: one past its
  limit on either side, text cut, and a served page read in part.
- **Scenario: js-verdict-thresholds** — `heavily`, `partly` and `independent` at the documented
  thresholds.
- **Scenario: js-hidden-h1-is-not-js** — an H1 the rendered page hides is compared as present: the
  static page stays identical (`extractor-keeps-hidden-headings-apart` in `extract-dom.test.ts`).
- **Scenario: js-canonicals-compare-as-a-set** — a canonical listed twice is the same canonical.
- **Scenario: js-canonical-changed**, **js-robots-changed**, **js-title-changed**,
  **js-content-added**, **js-links-added** — each rule fails and passes on its condition; none fails
  on a pending or unavailable comparison, nor for a tag that was not read.
- **Scenario: js-proven-change-is-reported-when-…** — with the served word scan at its limit, another title, canonical and
  `noindex` are still reported (one case per kind of cut).
- **Scenario: js-known-additions-stand-past-the-link-limit** — no served link and a full rendered list: the
  additions are said ("1,000+"); a full served list proves none.
- **Scenario: js-a-match-needs-every-heading** — the first 300 of 301 headings alike: not `identical`, and no pass.
- **Scenario: js-values-cut-at-their-limit-may-differ**, **js-block-counts-prove-a-block-was-added** — equal texts
  that were cut are `unknown`; more blocks than the other side has in all prove one was added.
- **Scenario: an address that a base could still move is not another one** (`capture-boundaries.test.ts`) — cut in the head:
  a relative canonical is not another one, an absolute one is; cut in the body both are.
- **Scenario: js-a-heading-not-read-is-not-an-empty-one** — "(heading text not read)", not "(empty heading)".
- **Scenario: javascript-panel-of-a-page-read-in-part** (`coverage-surfaces.test.ts`) — "Not read" for the side
  that was not, how many fields were "not read in full", and never "Same on both sides".

## Router (`javascript-router.test.ts`)
- **Scenario: javascript-refetch-is-guarded** — `javascript.refetchServed` checks the sender before
  anything, validates `{ page }` strictly, answers the service's boolean and fails closed without
  the service.

## Command palette (`javascript-palette.test.ts`)
- **Scenario: javascript-palette-actions** — "Open JavaScript panel" opens the panel (its own jump,
  `FEATURE_PANEL_JUMPS`); "Fetch served HTML again" is offered on a web page with a ready audit and
  calls `refetchServed` with that page.

## Panel focus (`javascript-panel.test.ts`)
- **Scenario: js-show-more-keeps-the-focus** — when "Show more" has nothing left to show it goes away and
  the focus is on the first item it added.
- **Scenario: js-fetch-again-keeps-the-focus**, **js-fetch-again-never-takes-the-focus-back** — "Fetch again"
  goes away with the comparison: the state card has the focus while the page is fetched and once it
  answered, unless the user moved it meanwhile.
- **Scenario: js-fetch-again-through-the-whole-audit** (`page-panels-focus.test.ts`) — in the SEO Sheet, where main audits the
  whole page again: the focus is never lost while the panel is away; once it is back, the closed
  "Served HTML" row, which holds the button, has it.

## Panel words (`javascript-panel.test.ts`)
- **Scenario: js-totals-of-both-sides** — 100 and 103 words match and both show; no images on either side is 0.
- **Scenario: js-part-claims-no-match** — with the served HTML cut: "Not read" and not "Not set", no "Same on both sides", no
  "Added by JavaScript"; with only the headings cut, the other fields keep their marks.
- **Scenario: js-same-only-when-identical** — "Same on both sides" is for the comparison (`identical`), not for its fields:
  with links added and removed, or not all read, and every field alike, the bar says that every field matches.
- **Scenario: js-cut-value-is-no-match** — two titles the same up to the limit have an empty mark and are not counted as a match.
- **Scenario: js-distinct-addresses-past-the-list** — 1,001 links on both sides: "1,000+ different web addresses" and that
  there may be differences, though none was found.
- **Scenario: js-seen-difference-stands** — a changed title and added links are said as such with other parts not read; they
  come first, then what is not known, then the matches.
- **Scenario: js-cut-address-does-not-open** — an added link whose address the audit cut has no "Open" and says why.

## End to end (`e2e/seo-javascript.e2e.ts`, loopback)
- **Scenario: js-injected-title-canonical-links** — a page whose title, canonical and links are
  added by JavaScript shows the diff (changed title, canonical only after rendering, links added) and
  the `js-canonical-changed` warning and `js-title-changed` / `js-links-added` notices.
- **Scenario: js-identical-page** — a static page shows "Identical".
- **Scenario: served-html-is-bounded** — a 50 MB page and a deeply nested page are compared on their
  first part (`partial`) or unavailable, and the app stays responsive.
- **Scenario: served-fetch-sends-no-cookies** — the page sets a cookie; the served fetch carries none.
- **Scenario: served-fetch-uses-profile-user-agent** — with a Googlebot render profile, the served
  fetch carries that user agent, and the panel says so.
- **Scenario: served-redirected-elsewhere-e2e** — signed in by a cookie, the tab shows `/account`;
  frost's cookieless fetch is sent to `/login`: "Served HTML unavailable", redirected, no rule.
- **Scenario: fetcher-set-cookie-not-stored** — a `Set-Cookie` on frost's fetch never reaches the
  browse session's cookies.
- **Scenario: hidden-h1-static-page-is-identical** — a static page with a CSS-hidden `<h1>` is identical.
