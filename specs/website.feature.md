# frost website

The public download site and the desktop app share this repository. The static
site builds independently from `website/` with its own npm lockfile. Its build
requires neither the desktop toolchain nor access to a Cloudflare account.

- **Scenario: production-site** — Given a clean install in `website/`, when
  `npm run ci` runs, it checks the Astro project and builds the homepage and
  installation guide. Both pages identify their HTTPS URLs on `frostbrowser.app`.
  The guide includes the SEO panels and all six GitHub release downloads.
- **Scenario: discovery** — The crawler instructions point to a sitemap index.
  Its sitemap lists only the homepage and guide. Missing paths use a noindex
  error page.
- **Scenario: publish** — The `frost-website` Worker serves the built files for
  the apex and www hostnames. Cloudflare builds changes to `website/*` on
  `main` and runs `npx wrangler deploy` only after the site checks pass.
  Pull requests run the same checks in GitHub CI without deployment credentials.
- **Scenario: current-release** — After each desktop release is public, update
  the site to its tag. `npm run check:release` fails if the pinned tag trails
  the newest published GitHub release, including prereleases, or if any of
  the six downloads or the checksum file is missing. With `--live`, check the
  deployed homepage and installation guide for those exact links and verify
  that both pages and `/llms.txt` point to the same release notes. Normal builds
  and pull request checks remain independent of the GitHub API.

## Search and sharing

- **Scenario: page metadata** — The homepage and guide each have one primary
  heading, one descriptive title, one distinct description and one absolute
  canonical link. Their Open Graph and X cards match the page and describe the
  actual preview image. The error page stays out of search and has no canonical.
- **Scenario: structured data** — The homepage identifies the site and the free
  browser in JSON-LD. The offer, supported systems and installer URLs match the
  published release. The guide describes a technical article about the same
  application. Missing pages have no structured data.
- **Scenario: machine-readable guide** — A Markdown index at `/llms.txt` points
  to the homepage, every guide section, the source repository and the current
  release. It uses the configured origin. The public `/sitemap.xml` shortcut
  redirects permanently to the index advertised in `robots.txt`.
