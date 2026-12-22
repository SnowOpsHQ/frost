# Feature: frost brand assets

Acceptance tests live in `apps/desktop/src/__tests__/brand.test.ts`.

- **Scenario: outlined-wordmark** — Both flat SVG lockups keep the 232×64 canvas, Crystal Prism
  tile and accessible name. The lowercase wordmark uses the same Geist Sans SemiBold outlines
  in both, in #18181b on light and #fafafa on dark. It renders without any installed fonts.
  Compare against the bundled 600 face at 38 px, baseline (80, 45) and −0.03 em tracking.
- **Scenario: social-preview-panel-count** — The brand kit transcribes the panel count on
  the 1280×640 social preview. Count each available `SEO_PANELS` ID once, including SEO Panels
  without audit categories. Check the artwork visually when the count changes.
  For publication, compare GitHub’s custom Open Graph image with the tracked PNG byte for byte.
- **Scenario: readme-glossy-lockup** — The README header uses a single 64 px high picture
  with the glossy dark PNG for dark mode and the glossy light PNG as fallback. The Brand
  section keeps the 96×96 app icon. On GitHub, check the selected image against the page
  background in both themes, including when the browser prefers the opposite theme.
- **Scenario: app-shows-glossy-mark** — The Start View and About frost show the app icon
  (`apps/desktop/assets/icons/icon.png`), the same Crystal Prism as the dock, installer and README.
  Both sit beside or above the `frost` wordmark, so the image is decorative. The tab row keeps the
  outlined FrostMark: at 16 px the glossy facets blur, and a glyph there follows the tab's color.
