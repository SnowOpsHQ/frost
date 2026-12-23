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
- **Scenario: update-guidance** — The download dialog and installation guide
  explain that users on alpha.3 or earlier need to install a newer build manually
  to get automatic update checks. The guide identifies Help → About frost and
  distinguishes updates applied on restart from manual DEB and Windows ZIP updates.
  The Linux instructions explain how to reopen the same AppImage if alpha.4
  closes without restarting after an update.
  The Windows instructions explain how portable ZIP users can find the verified
  installer if Show file opens File Explorer without selecting it.

## Guide navigation

- **Scenario: current guide topic** — At 900 × 1600 with a 20px default font,
  following a sidebar link or opening `/docs/#render-profiles` highlights only
  Render profiles and marks that link with `aria-current="location"`. When Rank
  tracking and Change history both scroll to the end of the page, switching
  between them updates the highlight even without a scroll event. Scrolling
  away resumes tracking the section being read. With scripting disabled, the
  sidebar still highlights the linked section when a topic fragment is present.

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

## Homepage

- **Scenario: prism navigation** — The Clear wordmark sits above the Geist headline.
  The crystal button replaces the header on the homepage. Hover or activate it to
  reveal Features, Docs, Changelog and GitHub. Moving between links keeps them
  open. Mouse departure dismisses the fan even after a quick click. Escape or
  choosing a link closes it. Features leaves the demo toolbar usable at all
  widths, including with enlarged fonts. Keyboard focus stays visible in a
  scrollable list. Links work by keyboard and without scripting. The guide and
  error page retain their home links and conventional navigation.
- **Scenario: centered prism** — At every width the button is centered above the
  wordmark and opens a symmetrical downward arc over a blurred backdrop at any
  scroll position. The backdrop covers the page on viewports up to 812 CSS pixels
  wide, and only the area around the arc on wider ones. Opening and closing leave the page in place. Scrolling down tucks
  the closed crystal partly above the top edge. Hovering or tapping the visible
  portion restores it and opens the menu. Scrolling to the top restores it.
- **Scenario: app captures** (`app-captures`) — The preview shows the real app,
  photographed on a sample site served from the same computer, so it matches the
  release people download. The agent’s reply is scripted and the search results
  are synthetic. Normal builds use the committed pictures and need neither the
  desktop app nor a display.
- **Scenario: preview views** — The tabs show Live audits, AI agent, Render
  profiles, Rank tracking and Change history. In the picture, Render and the
  agent button switch to their views and back. Above 1060 CSS pixels, the SEO
  Rail opens the panels. A new picture replaces the old one only once it is
  ready. Up to 730 CSS pixels wide, each view shows the part it describes at a
  readable size, and the tabs stay in place when its height changes. Choosing
  Features brings the preview into view from its top, with its tabs where both fit. Every
  picture has alt text. With scripting disabled, the preview shows Live audits.
- **Scenario: crystal rim** — Ice forms around the outside of the interactive
  preview, with reflected light on the wordmark and near the pointer. The artwork
  does not intercept controls or change the layout. Reduced motion shows the
  finished effect without animation.
