# Feature: SEO Sheet design review document

This is an offline decision aid for the [SEO Sidebar](../docs/ui-reference/SURFACES.md).
It proposes changes without applying them to Frost. Run the document checks with
`node --test docs/ui-reference/seo-sheet-review/review.test.mjs`.

- **Scenario: compare-each-surface** — Cover the SEO Rail, More Panels, SEO Sheet
  and the 16 SEO Panels. Each entry pairs a capture of the current app with a
  proposal, explains a risk and a strength, and maps three individually
  selectable recommendations to areas in the proposal. Each has a unique short ID.
- **Scenario: shortlist-across-surfaces** — Start with no decisions. Keep picks
  across navigation. Provide a searchable list, a starting set and a view
  restricted to picks. Supply copyable plain text with the chosen IDs and labels.
  Clearing picks must be reversible.
- **Scenario: review-without-storage** — Remember selections locally when
  possible. If storage is unavailable the document still supports selection and
  export in memory. The document makes no network requests for product data.
