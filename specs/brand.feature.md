# Feature: frost brand assets

Acceptance tests live in `apps/desktop/src/__tests__/brand.test.ts`.

- **Scenario: outlined-wordmark** — Both flat SVG lockups keep the 232×64 canvas, Crystal Prism
  tile and accessible name. The lowercase wordmark uses the same Geist Sans SemiBold outlines
  in both, in #18181b on light and #fafafa on dark. It renders without any installed fonts.
  Compare against the bundled 600 face at 38 px, baseline (80, 45) and −0.03 em tracking.
