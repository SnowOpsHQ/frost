# Margin · desktop design QA

## Findings

**P2 resolved · Overview after Back to findings.** In the first Electron capture, the selected
row offered “Check the page again” even though the same image was still present. It cost the
user a redundant audit. Overview now checks the live match when restored. It displays
“Show on page” for a unique match and requests a new audit when the target changes.
The [return capture](docs/ui-reference/browser-perspectives/qa/more.webp) and
`margin-rechecks-on-return` cover both outcomes. The final run had no page or console errors.

No P0, P1 or P2 design findings remain in the tested states. The Linux CI screenshot update
is a separate outstanding verification step.

## Visual comparison

| Evidence | State and size |
| --- | --- |
| [Selected concept](docs/ui-reference/browser-perspectives/margin.webp) | Margin with a missing-alt finding open, 1536 × 1024 source pixels |
| [Electron in Light](docs/ui-reference/browser-perspectives/qa/light.webp) and [Dark](docs/ui-reference/browser-perspectives/qa/dark.webp) | The same finding on the local guide fixture. Each window is 1536 × 1024 CSS px, 1536 × 1024 captured pixels, deviceScaleFactor 1 |
| [Overview detail](docs/ui-reference/browser-perspectives/qa/focus.webp) | Native-size crops of the concept, Light and Dark. Compare severity, selected edge, image source and fix |
| [App Settings, Images, restored finding](docs/ui-reference/browser-perspectives/qa/more.webp) | Left and right from 664 × 800 CSS px windows at 664 × 800 pixels. Center from the full-size capture. All at deviceScaleFactor 1 |

The concept is a flat image. Treating one source pixel as one CSS px gives the same frame as
the Linux X11 Electron capture. No density rescaling was needed. Captures include the native
Page Card. These are review images, separate from the automated screenshot baselines.

- **Layout.** Overview puts three fixes above the detailed scores. The indigo edge follows the
  selected row. The 360 px SEO Sheet, fine dividers, 12 px row insets, 8 px selection radius
  and thin outline keep the Page Card dominant. The concept gives the SEO Sheet more space.
  Frost keeps its resizable width, current SEO Rail pins, status glyphs and full score breakdown.
  At minimum width the Theme selector, close control and finding actions remain reachable.
- **Type.** Bundled Geist reaches system-ui fallback only if unavailable. The 18 px semibold
  heading uses 1.3 line height and −0.01 em tracking. The 13 px medium finding titles wrap at
  1.45 line height. Muted 12 px metadata truncates long URLs. The filename uses Geist Mono
  at 12 px with a monospace fallback. The denser text stays legible in both themes. Local
  antialiasing differs from the concept.
- **Color.** The existing Signal tokens give Light a #4f46e5 accent and Dark a #8b8cf8
  accent. The soft selection fill leaves the red and amber severity marks distinct. Text
  labels, shape and the selection edge carry meaning alongside color. No gradients were added.
- **Images and icons.** The guide's transparent test image has a visible “Missing alt”
  outline at its rendered bounds. The photograph and article composition in the concept
  belong to the invented website. Frost preserves the actual site's rendering. Existing
  vector controls stay sharp and use the same geometry in both themes.
- **Copy.** Counts, health, source and advice reflect the current audit. The test page has
  one missing attribute among two images. “Inspect image” opens Images with “No alt” active.
  “Back to findings” restores focus, selection, disclosure and scroll. An empty alt attribute
  stays distinct from a missing one.

## Motion and verification

The detail moves 4 px over 120 ms. The matched outline fades once in place. Reduced motion
skips both effects. A separate 1280 × 800 X11 run toggled the missing-alt finding 40 times
after four warm-ups. From a programmatic click to the observed `aria-expanded` change,
median latency was 0.9 ms and p95 was 1.0 ms. This measures the DOM update only. Page Card
bounds held for all 400 animation frame samples. Seven frame intervals exceeded 33.4 ms on
the virtual display. Hardware frame pacing and end-to-end input latency remain unmeasured.

- 3,941 unit tests passed across desktop, SEO core and IPC contract. Three were skipped.
  93 distinct Electron checks passed across runs, including keyboard focus, theme persistence,
  Quick open, narrow Agent Panel behavior, live target loss and external URL handling.
  Type checks, Electronegativity and Semgrep passed.
- The committed CI screenshots failed locally in 39 groups. A controlled comparison rendered
  49 states in both themes from the unchanged `dff9c2f0` build and Margin on the same Linux
  host. **90 of 98 images matched byte for byte.** The remaining eight
  are Overview, narrow Overview and the top and lower App Settings captures in both themes.
  The Error View initially inherited a different SEO Panel after a failed test restarted
  its worker. Replaying Permission Prompt Bar and Error View together matched all four images.

## Implementation checklist

- [x] Check System, Light and Dark in App Settings, including reload and unavailable storage.
- [x] Verify selection, inspection, return, explicit scroll, stale images and reduced motion.
- [x] Verify the SEO Rail stays available while the Agent Panel temporarily folds the SEO Sheet.
- [ ] Refresh the eight intended screenshots using the [Linux CI procedure](specs/visual-baseline.feature.md#baseline-procedure).
  Local screenshots were excluded from the baseline directory.
- [ ] Check native window controls on Windows and macOS, screen reader output and hardware frame pacing.

Local design QA final result: passed
