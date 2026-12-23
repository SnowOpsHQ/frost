# Feature: What is sent is about the page the user saw

Acceptance spec for `specs/page-ref.spec.ts` and `specs/page-ref.schema.ts`.

The chrome draws a button, a palette row or a question for one page. By the time the click reaches
main, the tab can show another one. So everything that sends something about the page on screen to
someone else names the page it was drawn for (`PageRef`: tab, document, address), and main does
nothing when that is not the page the tab shows. The page is only compared: main still builds what it
sends from its own state, never from the chrome's words.

## What sends page data, and its check
`PAGE_SEND_PROCEDURES`, each through the one helper (`onPage` in `packages/ipc-contract/src/page-ref.ts`,
over `samePage`), compared in the same turn as the call that sends:

| Procedure | Goes to | From |
| --- | --- | --- |
| `browser.openTool` | an "Open in" tool | the palette, after its question |
| `serp.openDestination` | an AI engine | the palette after its question, the SERP panel, the search editor |
| `serp.runProbes` | the page's site, as each crawler | the palette after its question, the Visibility panel |
| `checks.checkLinks` | the sites this page links to | the palette, the Links panel |
| `checks.checkSitemaps` | the page's site | the palette, the Indexability panel |
| `checks.checkHreflang` | the other language versions | the palette, the Indexability panel |
| `javascript.refetchServed` | the page's site | the palette, the JavaScript panel |
| `aiChecks.checkNow` | the user's AI provider | the palette, the Overview card |
| `gsc.inspect` | Google Search Console | the palette, the Search Console cards |
| `agent.send`, a skill run | the user's AI provider | the palette, the composer's Skill menu |

- `browser.openTool` also refuses an address with a query string its question did not mention
  (`command-palette.spec.ts`), and `serp.openDestination` a search (engine and query) other than the one on screen.
- `serp.openDestination` takes the page's parts by name beside its own (`tabId`, `documentSeq`, `url`). Every caller here
  sends them all. The last two may be left out only until the SERP panel change still being merged sends them
  too (without them only the active tab is compared); then they become required.
- `aiChecks.checkNow` and `agent.send` wait before they read the page, so they compare again after the wait.
- `checks.*` read the audit, so main also refuses unless the ready audit is of the document the tab shows
  (`seo-checks.feature.md`).
- **Every refusal is said.** A refused button says it on the SEO Sheet itself (`SheetFlash`), not in its panel: the
  reload that caused the refusal replaces the panel. A palette command says it in the status line. The old answer stays.
  The six that only start something answer `PageStart`, so "the page changed" is not mistaken for another reason.
- A refused `agent.send` shows the Agent panel's `page-changed` notice, whether the router or the session refused.
- A skill works on its chat's tab, which need not be the active one; every other row is about the active tab.

Not in the table, because main cannot put another page in its place:
- calls that carry the address itself and use exactly that (`browser.openBackgroundTab` for robots.txt, the
  sitemap and links, `gsc.performance`, `gsc.topQueries`, `gsc.countries`, `gsc.targetPages`, `crawl.start`);
- `gsc.openInspectionLink`, which opens Google's own link from the answer on screen;
- text the user typed or saved (`agent.send` with text, `aiAnswers.run`, the projects' and rankings' searches);
  the agent reads a page only through a tool, with that tool's own approval;
- the audit's own fetch of the page (`seo.rerun`, as on every load): it goes to the page's site only.

## Scenarios
- **Scenario: page-ref-names-tab-document-and-address** (`page-ref-router.test.ts`) — `pageRefOf` drops the user name, the
  password and the fragment and keeps the query; `samePage` is false for another tab, document or address.
- **Scenario: page-sends-refuse-another-page** (`packages/ipc-contract/src/__tests__/page-ref-router.test.ts`) — each of
  `PAGE_SEND_PROCEDURES` refuses, without touching its service, when the active tab is another one, holds another
  document or has another address (a query added), and when main has no browser state; it runs for the page shown.
  An input without `page`, or with a malformed one, is `BAD_REQUEST` (`serp.openDestination`: a malformed part).
- **Scenario: skill-from-an-empty-tab-reaches-the-session** (`page-ref-router.test.ts`) — a new tab is a page of its own
  (sequence 0, no address), not a changed one.
- **Scenario: page-refusal-is-said-by-the-control-that-asked** (`renderer/__tests__/page-refusals.test.ts`) — for each button
  over a `PAGE_SEND_PROCEDURES` entry: a refusal shows its words on the sheet, also once the panel is gone; a start says nothing there.
  The palette's commands answer the same words.
- **Scenario: checks-refused-after-a-reload-say-so-e2e** (`seo-checks.e2e.ts`) — the same address is reloaded under a pressed
  "Check again": the sheet says nothing was sent, no link is asked for, and it still says so while the page is audited again.
  Its button has the focus again; so has Indexability's "Check sitemaps".
- **Scenario: page-send-waits-then-compares-again** — `aiChecks.checkNow` (service test) and a skill run (session test)
  send nothing when the page changes while they wait for the store, the runtime, the served HTML, a chat, another
  check or a dialog.
