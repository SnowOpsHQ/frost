# Feature: on-page SEO rules and the health score

Spec: `specs/seo-rules.spec.ts` (`SEO_RULE_SPECS`, thresholds, `SEVERITY_WEIGHTS`, `SCORE_BANDS`)
and `specs/seo-snapshot.spec.ts` (`PageSnapshot`). Phase 2 Task 1; the image loading and size and
the social rules are Task 2 (`seo-panels.feature.md`); the structured-data rules (category `schema`)
are Task 3, with their scenarios in `seo-schema.feature.md` (tests in `schema-rules.test.ts`). Implemented by
`packages/seo-core` (`@app/seo-core`): pure TypeScript, no Electron, DOM or Zod. Each rule scenario
maps to one named test in `packages/seo-core/src/__tests__/rules.test.ts` with a **passing** and a
**failing** fixture snapshot (`fixtures.ts`: a clean page every rule passes on, changed as each
scenario says).

A rule is `{ id, category, severity, title, why, fix, check(snapshot) }`; `check` answers `null`
(pass) or the finding's details: `facts` (labelled values, e.g. the title and its length) and up to
`FINDING_SAMPLE_LIMIT` `samples` (the offending values: image sources, link targets …), plus `count`
where the rule counts elements. Lengths are code points of the normalised value
(`CappedText.length`). Rules about "the title", "the meta description" and "the canonical" look at
the first of each (for the description: the first one **with text**, so an empty tag before it
changes nothing); rules over images and links look at the snapshot's (capped) lists.

## Catalog (`rules.test.ts`)
- **Scenario: catalog-matches-spec** — `RULES` has exactly the ids of `SEO_RULE_SPECS`, in the same
  order, each with the spec's category, severity, title, why and fix.
- **Scenario: clean-fixture-passes-every-rule** — the clean fixture fails no rule (`runAudit` has no
  findings, score 100). Its structured data (an Organization, its WebSite and the Article in one
  `@graph`) passes every `schema` rule.
- **Scenario: title-matching-h1-is-fine** — a title equal to the H1 fails no title or heading rule.

## Title
- **Scenario: title-missing** — fails with no `<title>`; passes with one.
- **Scenario: title-empty** — fails when the first title's text is `''`; passes with text. Not
  reported with `title-missing`.
- **Scenario: title-multiple** — fails with two titles (facts: the count); passes with one.
- **Scenario: title-too-short** — fails when narrower than `TITLE_MIN_CHARS` average lowercase Latin
  letters (since the Phase 2.5 Task 3 review; facts: the title, its length, its width and the
  minimum); passes at `TITLE_MIN_CHARS` `x`; 40 narrow `i` fail; not reported for a missing or empty
  title. Full-width titles: `seo-content.feature.md`, `cjk-title-has-a-passing-range`.
- **Scenario: title-too-wide** — replaced `title-too-long` in Phase 2.5 Task 3: fails when the title is
  wider than the desktop budget (`seo-content.feature.md`, Rules, which has its scenarios).

## Meta description
- **Scenario: meta-description-missing** — fails with none, or only empty ones; passes with text,
  also when an empty one comes first, and while one of the page's was not read.
- **Scenario: meta-description-too-short** — fails when narrower than `DESCRIPTION_MIN_CHARS` average
  lowercase Latin letters (a width since the Phase 2.5 Task 3 review); passes at `DESCRIPTION_MIN_CHARS` `x`;
  measures the first description with text (an empty one before a short one still fails, an empty
  one before a good one passes).
- **Scenario: meta-description-too-wide** — replaced `meta-description-too-long` in Phase 2.5 Task 3:
  fails when the first description with text is wider than the desktop budget (`seo-content.feature.md`).
- **Scenario: meta-description-multiple** — fails with two; passes with one.

## Headings
- **Scenario: h1-missing** — fails with no H1 (an H2 alone is not one); passes with one, and while one may
  follow the headings that were read.
- **Scenario: h1-multiple** — fails with two H1s (samples: their texts); passes with one.
- **Scenario: h1-empty** — fails when an H1 has text `''`; passes when every H1 has text.
- **Scenario: heading-level-skipped** — fails for H1 → H3 (samples: `H1 → H3` with the deeper
  heading's text); passes for H1 → H2 → H3 → H2 and when going back up any number of levels; the
  first heading may be any level.

## Canonical
- **Scenario: canonical-missing** — fails with none; passes with one.
- **Scenario: canonical-multiple** — fails with two (samples: their hrefs); passes with one.
- **Scenario: canonical-relative** — fails for `/page` and `//host/page`; passes for `https://…`.
- **Scenario: canonical-off-host** — fails when the canonical's host differs from the page's;
  passes for the same host, and for `www.` added or removed.
- **Scenario: canonical-og-url-mismatch** — fails when `og:url` names another URL; passes when it
  matches (a `#fragment` ignored), and when either is absent.
- **Scenario: canonical-has-query** — fails for a canonical with `?query`; passes without one.

## Indexing
- **Scenario: robots-noindex** — fails for `noindex` (any case, among other tokens) and `none` in
  the generic `robots` tag, and in a `googlebot` tag alone (`NOINDEX_VERDICT_NAMES`); the finding's
  facts name each tag (`Meta robots (googlebot)` → `noindex`); passes for `index, follow`, with no
  robots meta, for `noindex` in a tag frost does not read, and for a `googlebot-news` or `bingbot`
  tag (Task 4: those are `robots-noindex-other-bot`).
- **Scenario: robots-noindex-other-bot** — fails for `noindex` / `none` in a `googlebot-news` or
  `bingbot` tag, naming it; passes for the generic and `googlebot` tags. It never caps the score.
- **Scenario: robots-nofollow** — fails for `nofollow` and `none` (generic or crawler-specific,
  named likewise); passes for `noindex` alone.

## Language and mobile
- **Scenario: lang-missing** — fails for `lang` `null`; passes for `en`.
- **Scenario: viewport-missing** — fails for no viewport and an empty one; passes with one.

## Content
- **Scenario: content-thin** — fails below `THIN_CONTENT_WORDS` words; passes at it, and passes
  when the count is `textTruncated` or the page read in part (incomplete counts never accuse a page of being
  thin).

## Images
- **Scenario: images-missing-alt** — fails when an image's `alt` is `null` (count: how many;
  samples: their sources); passes when every image has an alt, including `alt=""`.
- **Scenario: image-alt-too-long** — fails above `IMAGE_ALT_MAX_CHARS` (by full length); passes at it.

## Image loading and size (Phase 2 Task 2)
- **Scenario: images-missing-dimensions** — fails for a rendered image without a `width` or a
  `height` attribute, or with an empty one (count, samples: sources); passes with both, for an image
  CSS sizes (`cssSized`: a computed `aspect-ratio`, or `width` and `height` declared together), and
  for an image with no layout box (`rendered` `null`).
- **Scenario: images-oversized** — fails when the file's width or height (`natural`, corrected for
  `srcset` density by the extractor) is more than
  `IMAGE_OVERSIZE_FACTOR` × the rendered one (samples: source, natural and rendered sizes); passes at
  exactly the factor, when either size is unknown, for a rendered size of 0, and for SVG images (by
  extension, any case, query ignored, or a `data:image/svg+xml` URL).
- **Scenario: images-lazy-in-first-viewport** — fails for `loading="lazy"` (any case) on an image in
  the first viewport (count); passes for lazy images below it and eager or unset ones in it.

## Links
- **Scenario: links-empty-anchor** — fails when a link's text is `''` (count, samples: targets);
  passes when every link has text.
- **Scenario: links-javascript-href** — fails for a `javascript:` link; passes for `http(s)` and
  `mailto:` links.
- **Scenario: links-nofollow** — fails when a link's `rel` has the token `nofollow` (count); passes
  for `noopener` and `sponsored` only.

## Social (Phase 2 Task 2)
- **Scenario: og-title-missing** — fails for no `og:title` (`None`) or an empty one (`Empty`);
  passes with text.
- **Scenario: og-description-missing** — fails for none or an empty one; passes with text.
- **Scenario: og-image-missing** — fails for none or an empty one, also when only `twitter:image`
  is set; passes with one.
- **Scenario: og-image-not-https** — fails for a relative value (`/img.png`, `img.png`,
  `//cdn/img.png`: `Relative URL`) and for another scheme (`http:`: `http: URL`); passes for
  `https://` (any case); not reported when there is no `og:image`.
- **Scenario: twitter-card-missing** — fails for no `twitter:card`; passes with one.

## URL
- **Scenario: url-too-long** — fails above `URL_MAX_CHARS` without the fragment; passes at it, and
  a long `#fragment` alone never fails.
- **Scenario: url-uppercase** — fails for an uppercase letter in the path; passes when only the host
  or query has one, and for percent-escapes (`/wiki/%E6%9D%B1%E4%BA%AC`), but fails when a letter
  outside them is uppercase (`/Wiki/%E6`).
- **Scenario: url-underscores** — fails for `_` in the path; passes when only the query has one.

## Audit and score (`audit.test.ts`)
- **Scenario: run-audit-ranks-findings** — `runAudit` answers every failing rule once, errors
  first, then warnings, then info, each group in catalog order; the counts per severity match.
- **Scenario: score-is-100-without-findings** — no findings → 100, band `good`.
- **Scenario: score-weights-by-severity** — one error 80, one warning 93, one info 99, an error and
  three warnings 64 (`SEVERITY_WEIGHTS`, rounded).
- **Scenario: score-counts-each-rule-once** — fifty images without alt weigh the same as one.
- **Scenario: score-is-monotonic** — adding a finding never raises the score; it stays in 0–100.
- **Scenario: score-bands** — 90 → `good`, 89 and 60 → `fair`, 59 and 0 → `poor`.
- **Scenario: score-caps-noindex** — `robots-noindex` alone scores `NOINDEX_SCORE_CAP` (59, band
  `poor`) instead of 93, the audit is `indexable: false` and its page facts name the tags that ask
  (`noindexFor`); a lower score with noindex stays lower; without it the audit is `indexable`.
- **Scenario: passed-counts-rules-that-ran** — the audit's `passed` (the Overview's "N checks
  passed") counts the rules that apply to the page (`rules/applies.ts`: not HSTS or mixed content on a page
  not served over https, INP's two before the reader has used the page, the Sitemap line of a robots.txt the
  server refused to give, nor a site check that has not run),
  whose every input was read in full (What was read, below), and that found nothing. The clean fixture (no
  measurement, served HTML, accessibility check or site checks) counts every other rule; with all of them
  collected and passing, every rule. Every catalog rule is either one that needs more than the page's own
  HTML and URL or one that reads only those, and on a page with nothing collected exactly the latter run,
  so a new rule must be classified.
- **Scenario: panel-status** — `panelStatus` is `error` with an error in the panel's categories,
  `warn` with a warning and no error, `pass` with only info findings or none.
- **Scenario: page-facts-summarise-links-images-and-social** — the audit's facts count internal,
  external, other and nofollow links, images and images without alt over the snapshot's lists, and
  carry the page's totals, the lists themselves (the Links and Images panels' rows) and the social
  tags.

## What was read (`packages/seo-core/src/coverage.ts`; `coverage.test.ts`, `apps/desktop/src/renderer/__tests__/coverage-surfaces.test.ts`)
frost reads a page within limits, so what it did not find may still be there. One module says what was read:
`auditCoverage(audit, accessibility)` takes the audit (and the accessibility run as it stands) and gives, for
each thing the rules read (`ReadInput`: the title, the canonical, the headings, robots.txt, each vital and so
on) and for each of the 19 check areas, whether it was read in full, in part or not at all, and why in a few
words ("Checking…", "Not run", "Incomplete", "Not measured", "Not available", "robots.txt not read",
"Headers not read", "Not read", "Partial"). `RULE_READS` names what each rule reads, and an area is read in
full only when all its rules read was.

One principle decides every rule, verdict and label. The truth is of each claim, not of an area or a rule:

- **Seen is a fact**, however much was not read: a value that is there, a proven difference, a malformed
  value. It is always reported.
- **Not seen is a fact only where it was looked for to the end**: in the very input, and the side, header, node
  or field, it would be in. Otherwise it is not known, and is said so ("Not read", "Partial", "Not known").
- **A pass needs every input its verdict uses read to its end; a problem needs only its own evidence.**
- **A capture that drops anything says so in the data** (values, properties, characters: `headersDropped`,
  `truncated`, the totals), or nothing after it can know. A text that was cut may have lost a part of its last
  word, so that word is not one it has, unless it is one that decides (`DECIDING_WORDS`: noindex, nofollow, none,
  sponsored, ugc, canonical, alternate): "… noindex" that ends at the limit is noindex. That a longer, unknown word may have begun so
  is accepted.
- **The cut is recorded where it is made, on the very value.** Each kept text, address, attribute, block and
  list has its own mark (`truncated`, `hrefTruncated`, `headingsTruncated`, `truncatedFields` and so on,
  `seo-snapshot.spec.ts`). Nothing is guessed from a length: a value exactly at its limit is whole. An element whose
  end the served HTML never reached has an unfinished value. A list that was finished stays so when a later
  step ran out of time, and an anchor's text is one thing and its `rel` another.
- **Where one value decides, only that one has to be whole**: the first Strict-Transport-Security, the first
  canonical, a quoted parameter with its closing quote. What follows it may be cut. What came before it may not: after a
  Link header that was cut, a later one is not taken for the canonical, and nothing is said of it (no "elsewhere", no conflict).
- **A limit is applied before anything else reads the value**: no trim or split of a whole attribute. A value whose first
  part does not tell is cut.
- **No finding is no pass.** A row, a mark or a label that says "good" asks the same as a passed rule does.

- The audit's `passed`, Overview, On-Page, the AI-readiness score and strip, the SEO Rail's marks and
  DevTools' Issues tab all take it from there. None decides alone, so none calls clean, counts as passed or
  calls missing what was not read. The other panels' "no issues" lines and "None"s ask it too.
- A total counts the whole page, however little time was left: none on the page is a full answer.
- What was found stays: an area read in part keeps its findings, with the reason beside them.
- A rule that reports something missing (`h1-missing`, `meta-description-missing`, `content-thin`,
  `hreflang-missing-self`, `hreflang-no-x-default`, `robots-txt-no-sitemap`, a security header, a property or
  price a node lacks) does so only where that thing would be: one header, one node. Which header
  was read in full is `headerReading`; which node, the schema report's own (`seo-schema.feature.md`); which side
  of the served and rendered page, the comparison's fields and lists (`seo-javascript.feature.md`).
- What a header may overrule waits for the headers too: an http resource (`upgrade-insecure-requests`), inline scripts
  that the page's own meta policy allows (a stricter policy). robots.txt over its limit is what crawlers read too.
- `requests.unavailable`: a request that hides its size makes the page's weight a lower bound, so Page speed
  is "Partial" with one. INP without a value is no gap: there was nothing to measure. A Link header may carry
  hreflang links, so with unknown headers hreflang is "Headers not read".
- robots.txt over its size limit is "Partial", and its checks are not judged. The crawlers' own rows stay:
  a crawler ignores the rest too.
- A robots.txt frost was refused (a 4xx other than 404, 410 and 429, too many redirects, a private hop) blocks no crawler,
  so the crawl rules are judged; what the file says is not known, so `robots-txt-no-sitemap` does not apply.

- **Scenario: a-deciding-word-at-the-cut-counts** (`indexability.test.ts`) — noindex, nofollow, sponsored and canonical as the
  last word before the limit count, in a meta, a `rel` and a header; the start of another word does not.
- **Scenario: a value past what is looked at of it is cut** (`capture-boundaries.test.ts`) — white space longer than
  the budget before a value: cut, not empty, and never trimmed or split whole.
- **Scenario: coverage-full-when-everything-was-read** — a page with everything collected: every input and
  area full, every rule passed.
- **Scenario: coverage-each-field-on-its-own** — the table (`coverage-cases.ts`): each field of the audit
  that says something was cut, capped, timed out, unavailable or pending, alone on that page, leaves exactly
  its areas not read in full, with a reason. No rule that reads it counts as passed, none reports a thing
  missing, and the AI-readiness marks, score and count agree.
- **Scenario: coverage-knows-every-field-that-says-so** — a field of the audit whose name says so is in the
  table, or in its list of those that leave no check unread, with the reason. A new one fails until it is.
- **Scenario: coverage-why-in-the-most-telling-words** — of several reasons the first in the order above; one
  tag not read is "Partial" for an area that read others.
- **Scenario: coverage-none-on-the-page-is-an-answer** — no images, links, headings, robots metas or canonical
  on a page read in part: all read, and `h1-missing` and `canonical-missing` stand.
- **Scenario: coverage-keeps-what-was-found** — an empty H1 among headings read in part, and each rule about
  something missing on both sides of its limit.
- **Scenario: coverage-every-claim-on-every-cut** (`coverage-claims.test.ts`) — generated: pages with a known
  problem for each rule and AI check, and pages without one, each with every possible cut in turn (each list at each
  length, each header dropped, cut or unavailable, each side of the comparison, each text, block, item, property
  and value). A finding of the cut page is one of the page read whole; one whose evidence was read is still
  reported; a rule passed, and an AI check passed, only as on the page read whole. With nothing cut, findings,
  passes and scores are those of the audit before it knew what was read (`coverage-claims.main.json`). The same
  at the capture's own limits: values one under, at and one over each, in ASCII and in emoji, a header cut at
  each of its parts, and of two values the first whole and the second cut.
- **Scenario: capture-boundaries** (`apps/desktop/src/main/seo/__tests__/capture-boundaries.test.ts`) — the
  extractor and the served parse mark a value as cut one past its limit (in code points where it is measured in
  them) and not at it; an open `<title>`, heading or JSON-LD block at the end of a cut body is unfinished, one closed before
  it is whole; an anchor's text and its `rel` are marked apart; a deadline in the text walk leaves the headings whole.
- **Scenario: coverage-surfaces-pass-a-page-read-whole**, **coverage-surfaces-agree** — over the same table:
  Overview's strip, legend, Checks list and all-clear line, the search preview, On-Page, the SEO Rail, the AI
  strip and DevTools' Issues never say or count "passed" for an area in it, nor that the page lacks what it has.
- **Scenario: on-page-words-for-what-was-not-read** — "Title and description not read" with no "0 characters",
  "Canonical not read, robots not read", "5 headings · not read", "300 H2 in the first 300", "1 of 9 read".
- **Scenario: coverage-panels-claim-only-what-was-read** — over the same table: Links, Images, Schema, Speed,
  Compliance, Indexability and Content's preview say "no issues", "None" or "No title" only where all was read.
