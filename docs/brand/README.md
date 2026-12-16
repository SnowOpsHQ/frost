# frost Brand Kit

Visual identity and brand assets for **frost** — a desktop SEO browser with an AI agent, built on the **Signal** design system (`apps/desktop/src/renderer/tokens.css`).

## Identity

- **Name:** `frost` (always lowercase in the wordmark; sentence-cased only when required by OS/platform rules)
- **Mark:** **Crystal Prism** — a faceted hexagonal crystal on matte obsidian-zinc with cool silver and Signal indigo refraction
- **Tagline:** *Desktop SEO browser with an AI agent.*

## Palette (Signal)

| Role | Token | Hex |
|---|---|---|
| Accent (Signal Indigo) | `--accent` | `#4f46e5` |
| Accent Hover | `--accent-hover` | `#4338ca` |
| Obsidian Ink / Dark Tile | `--inverse` / `--text` | `#18181b` |
| Sheet Light | `--bg-sheet` | `#fafafa` |
| Window Light | `--bg-window` | `#ececee` |
| Muted Text | `--text-muted` | `#52525b` |

## Typography

- **Primary UI & wordmark:** Geist Sans (bundled in `apps/desktop/src/renderer/fonts.css`), semi-bold (`600`), tight tracking (`-0.03em`) for the lowercase `frost` wordmark.
- **Technical / code / metrics:** Geist Mono.

Both flat SVG lockups contain outlines of `Geist-SemiBold.woff2` from the desktop app’s
[`geist` dependency](../../apps/desktop/package.json). They need no installed fonts.
The wordmark starts at (80, 45) on the baseline. At 38 px, each of the font’s 1,000 units
per em scales to 0.038 px, with 30 units removed between letters for tracking.

## Assets

### Brand Kit (`docs/brand/`)
- [`lockup-light.png`](lockup-light.png) — The app icon (`icon.png`) + Geist SemiBold `frost` wordmark for light backgrounds (`337×124`, transparent; the README header)
- [`lockup-dark.png`](lockup-dark.png) — The same lockup for dark backgrounds
- [`mark.svg`](mark.svg) — Monochrome vector Crystal Prism mark (`currentColor`, `48×48` viewBox)
- [`mark-color.svg`](mark-color.svg) — Simplified flat vector of the Crystal Prism tile (`64×64` viewBox), for small sizes
- [`lockup-light.svg`](lockup-light.svg) — Flat vector mark + `frost` wordmark for light backgrounds
- [`lockup-dark.svg`](lockup-dark.svg) — Flat vector mark + `frost` wordmark for dark backgrounds
- [`social-preview.png`](social-preview.png) — GitHub repository social preview (`1280×640`) with the “16 SEO Panels” badge

### Desktop Application Icons (`apps/desktop/assets/icons/`)
- `icon.icns` — macOS app bundle & DMG icon (multi-resolution `16×16` through `1024×1024`, Apple HIG grid inset)
- `icon.ico` — Windows executable & Squirrel installer icon (`16`, `24`, `32`, `48`, `64`, `128`, `256` px)
- `icon.png` — Linux `.deb` (`/usr/share/pixmaps/frost.png`) & AppImage icon (`512×512` transparent RGBA PNG)

For macOS, compile the ten standard and Retina PNGs with `iconutil -c icns -o icon.icns icon.iconset` on a Mac.
Use the 16, 32, 128, 256 and 512 point sizes at 1× and 2×. Apple's tool writes the small 1×
images as ARGB. Putting PNGs in the `icp4` and `icp5` slots can produce colorful static in Finder
even when an image viewer shows the right artwork. Check the built app in Finder at small sizes.

## README themes

Keep the glossy PNGs in the [README](../../README.md) header using
[GitHub’s `<picture>` pattern](https://github.blog/changelog/2022-05-19-specify-theme-context-for-images-in-markdown-beta/).
It gives other renderers one image with a light fallback. GitHub also supports
[`#gh-dark-mode-only` and `#gh-light-mode-only`](https://github.blog/changelog/2021-11-24-specify-theme-context-for-images-in-markdown/).
Those worked in GitHub’s Markdown styles, but viewers that ignore the fragments can show both images.

On the public repository at `04bcdc1f`, the header’s `currentSrc` followed the browser in
automatic mode. To check fixed themes, we set GitHub’s `data-color-mode` locally and mounted a
fresh copy of its `<themed-picture>` for each combination. With either browser preference,
GitHub disabled the dark source on white and enabled it on dark, showing one 64 px high
lockup in all four cases. Changing the attribute alone left the already mounted picture
unchanged. This check covers initial selection. We didn’t test switching a signed-in
account’s theme. Without GitHub’s script, the browser preference can differ from the
page background.

## Social preview

Count each available ID in [`SEO_PANELS`](../../specs/seo-sidebar.spec.ts) once.
The [SEO Sheet](../../apps/desktop/src/renderer/components/SeoSidebar.tsx) has 11 SEO Panels
with audit status dots and five without them (SERP, Visibility, Search Console, Changes and
Inspector). Unpinning a panel moves it to More Panels and leaves the count unchanged.
The [`empty-tab-shows-hint` test](../../apps/desktop/e2e/seo-sidebar.e2e.ts) checks that the
default SEO Rail shows an enabled button for every ID.

GitHub stores a separate copy of the preview. After changing the artwork, upload the PNG in
[repository settings](https://github.com/SnowOpsHQ/frost/settings) under **Social preview**.
Download the image referenced by the repository page’s `og:image` and compare its SHA-256
with the file here.
