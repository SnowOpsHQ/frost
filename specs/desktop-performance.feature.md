# Desktop performance

Use the same local fixture and measurement code on both revisions. Report medians for
fresh profiles, first visible score, SEO Sheet interaction and their combined elapsed
time separately from worker or repeated lookup timings. Never use a timing threshold
as a correctness test.

- **Scenario: first-load-audit** — After an active document finishes loading, allow
  100 ms for redirects and immediate route changes before extraction. A main-frame
  route change within that window takes over the timer and uses the existing SPA
  quiet period and maximum wait. No change to manual reruns or background tabs.
- **Scenario: on-demand-axe** — The accessibility engine loads only if requested
  and absent from the isolated world. A document change during loading cancels injection.
- **Scenario: independent-table-rows** — Expanding a link or image updates the
  selected and previously expanded rows. All results remain keyboard accessible.
  Changing a filter resets expansion and keeps original image indices for previews.
- **Scenario: crawl-audit-summary** — Site Crawl computes the same ranked findings,
  score, indexability and canonical as the full audit restricted to the crawl rules.
  It does not build unrelated SEO Sheet reports. Reuse a robots parse only for
  identical successful bodies. A worker must not keep a discarded fetch or its
  parse alive. Reevaluate the path, fetch metadata and agent each time.
- **Scenario: copy-once-per-audit** — Repeated Command Palette previews and
  clipboard reads share expensive formatted output on the same immutable audit.
  A new audit with the same URL and timestamp must never get old values.
- **Scenario: screenshot-opaque-spans** — Copy consecutive opaque pixels together.
  Skip transparent pixels and preserve the existing rounded premultiplied blend
  even for unaligned bitmap slices.
- **Scenario: no-unused-declarations** — TypeScript reports no unused locals,
  imports or parameters in the apps, shared packages and specs with both unused
  checks enabled. Count a diagnostic once across overlapping projects. Do not
  count live code that happens to be exported, or helpers used by tests.
  Remove the unreferenced private schema wrapper and tool input type aliases
  after checking consumers, including namespace imports and barrel exports.
- **Scenario: storage-byte-counts** — Usage, retention and reading limits use
  SQLite's stored byte lengths without loading the JSON payloads to cast them.
  Count all stored bytes including multibyte text and embedded zeroes.
- **Scenario: shared-thumbnails** — The Images panel uses one visibility observer.
  Leaving the viewport releases the thumbnail and a late result cannot restore it.
- **Scenario: shared-robots-fallback** — Crawlers using the same wildcard group
  share rule matching for a path. Explicit groups, including empty groups, still win.
- **Scenario: distant-rows** — Expanding a link never reparses the other
  destinations. Chromium can defer layout of offscreen rows while the DOM,
  tab order and filter counts cover the full list.
  When a row receives keyboard focus, remove paint containment so that the
  focus ring can extend beyond the row.
- **Scenario: robots-rule-candidates** — On consecutive pages under the same
  path prefix, skip rules already excluded by that prefix in large groups. Keep
  root, wildcard and end-anchored rules, preserving group order and Allow ties.
