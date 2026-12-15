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
