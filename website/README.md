# frost website

Static Astro site for [frost](https://github.com/SnowOpsHQ/frost). The preview shows captures of the real app on a sample site. It makes no requests to the example site, an AI provider, or the GitHub API. Downloads link directly to GitHub Releases.

## Run locally

Run these commands from `website/` with Node 24 and npm. The site has its own lockfile so it builds without the Electron workspace.

```sh
npm ci
npm run dev
```

The home page is at `/` and the installation guide is at `/docs/`.

## Check a production build

```sh
npm run ci
npm run check:release
npm run deploy -- --dry-run
npm run preview:cloudflare
```

`npm run ci` type-checks the site, runs the web guidance scanner, builds the static pages and tests the output. GitHub runs these checks for pull requests that change `website/`. The release check separately verifies the downloads on GitHub.

The dry run builds the site and checks the Wrangler configuration locally. The Cloudflare preview serves `dist/` using the same static asset routing as production. Check `/`, `/docs/#seo-panels`, and an unknown path for the custom 404 page. Only fingerprinted assets under `/_astro/` have immutable caching.

## Publish to Cloudflare

[Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) serves the site without a database or application server. The production origin defaults to `https://frostbrowser.app`. Leave `SITE_URL` unset for production. Override it only to build for another origin. It controls canonical links, social metadata, structured data, the sitemap, `robots.txt` and `llms.txt`.

The `frost-website` Worker connects to `SnowOpsHQ/frost` in **Settings → Builds**. Keep the automatic deployment credentials in Cloudflare. GitHub CI needs no deploy token or registrar access.

| Workers Builds setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `website` |
| Watch paths (include) | `website/*` |
| Build variable | `SKIP_DEPENDENCY_INSTALL=true` |
| Build command | `npm ci && npm run ci` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch builds | Disabled |

The explicit install uses the site's npm lockfile. For a manual deployment, sign in with `npx wrangler login`, confirm the account with `npx wrangler whoami` and run `npm run deploy`.

Porkbun is the registrar and Cloudflare serves DNS. Wrangler manages both custom domains. A [Single Redirect](https://developers.cloudflare.com/rules/url-forwarding/examples/redirect-www-to-root/) in the Cloudflare zone sends HTTP and `www` traffic to the HTTPS apex and preserves the path and query string. This rule is independent of Worker deployments.

After deployment, check HTTPS on both hosts, the redirect for `https://www.frostbrowser.app/docs/?from=www`, and the URLs in [the sitemap index](https://frostbrowser.app/sitemap-index.xml). `/sitemap.xml` redirects to that index. Check that [the machine-readable guide](https://frostbrowser.app/llms.txt) points to the current release and the sections in `src/lib/guide.ts`.

## Check the web experience

`npm run check:web` runs the pinned [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) legacy scanner with telemetry off. It checks a subset of the guides. Review any matches in context, especially code that only runs in browsers missing a feature.

Before publishing, check both pages on the production preview.

- At 1024 × 1024 and at 900 × 1600 with a 20px browser default font, choose Features from the prism and click the center of Render in the preview’s address bar. Confirm the preview switches to Render profiles and the prism stays closed. A quick mouse click on the prism followed by moving away should dismiss the links.
- Try every preview tab and, above 1060 CSS pixels, every button on the preview’s sidebar. Each button should sit on the item it opens. On a phone, the tabs should stay in place when the preview’s height changes.
- Navigate with Tab, Shift+Tab, arrow keys, Home and End. Open the installer picker, close it with Escape and check that focus returns to the button.
- At 900 × 1600 with a 20px default font, open `/docs/#render-profiles`. Follow Rank tracking, Change history and Rank tracking again. Check that exactly one sidebar link is highlighted and matches the selected topic, even when the page cannot scroll farther. Repeat with JavaScript off.
- With JavaScript on, scroll back up and confirm the highlight follows the section. Check that searching for text in an inactive tab reveals its panel in browsers that support `hidden="until-found"`.
- Try a 320 CSS pixel viewport, 200% text size, dark mode, forced colors and reduced motion. At larger text sizes, scroll the tab strips to reach additional tabs.
- With JavaScript off, follow the download link to the guide and confirm all six installer links are available.
- Run Lighthouse on both routes. Check the largest visible image and layout shifts after changes to artwork or fonts.

## Update the SEO panel screenshots

The light and dark PNGs in `src/assets/panels/` are copies of the desktop visual test baselines in `apps/desktop/e2e/__screenshots__/visual.e2e.ts/` as of v0.1.0-alpha.12. They show the real app with sample data. The tests hide changing values such as load times and capture timestamps.

Keep each pair named `seo-<panel id>-{light,dark}.png` using the IDs in `src/lib/guide.ts`. For SERP and Visibility, use the populated `seo-serp-ownership` and `seo-visibility-table` captures. The original files are 1280 × 800. If the app layout changes, check the crop in `src/components/SeoPanels.astro`. Compare the alt text and the instructions in `src/pages/docs.astro` with the new captures.

## Update the homepage preview

`apps/desktop/e2e/website-captures.ts` runs the real app on a sample architecture site served from your computer and photographs its window. The agent’s reply is scripted and the search results are synthetic. The pictures in `src/assets/app/` are made from those captures.

You need Linux with Xvfb and ImageMagick, plus both sets of dependencies: the workspace’s and this site’s. Run these commands from the repository root. The window must be the only one on the virtual display.

```sh
export WEBSITE_CAPTURES="$(mktemp -d)"
pnpm --filter @app/desktop build
env -u WAYLAND_DISPLAY GDK_SCALE=1 xvfb-run -a -s "-screen 0 2560x1600x24" \
  pnpm --filter @app/desktop exec playwright test -c playwright.website.config.ts
npm --prefix website run images:app -- "$WEBSITE_CAPTURES"
```

Look at every picture before you publish it. If the app layout changed, update the crops in `scripts/app-images.mjs`, the button positions in `src/styles/demo.css` and `src/lib/showcase.ts`, and the alt text in `src/lib/showcase.ts`.

## Update a download

1. After publishing each [GitHub Release](https://github.com/SnowOpsHQ/frost/releases), review the release notes for platform support and signing changes.
2. Set the version without the leading `v` in `src/lib/release.ts`. Check filenames, architecture and signing text there, and the platform instructions in `src/components/Install.astro`. Update the signing summary in `src/components/Downloads.astro` if needed.
3. [Prepare, sign and verify the update feeds](../docs/engine-maintenance.md#prepare-sign-and-renew-a-feed) in this PR. Update the installation guide when the first updater-enabled release ships. Users on alpha.3 or earlier must install it manually.
4. Run `npm run check:release` to compare all six installer URLs and the checksum URL against the newest public GitHub release, including prereleases. This command needs internet access. Normal builds are independent of that API.
5. Run `npm run ci`, then merge the website update to `main` through a pull request. Cloudflare deploys the site.
6. Run `npm run check:release -- --live` after deployment and `node scripts/engine-updates.mjs --watch` from the repository root. Check that the homepage, installation guide and `/llms.txt` all point to the published release.

The official Crystal Prism icon and social preview come from the [frost brand kit](https://github.com/SnowOpsHQ/frost/tree/v0.1.0-alpha.2/docs/brand). The homepage uses Geist with the Clear wordmark. The guide and error page retain Space Grotesk. The homepage prism opens on hover, tap or keyboard activation. It is centered at every width and tucks into the top edge while scrolling. The two decorative ice assets follow the preview’s responsive layout. Both fonts are served locally. The alpine backgrounds are generated artwork, as is the photograph on the preview’s sample site (`apps/desktop/e2e/assets/forest-house.webp`).
