# Margin · desktop design QA

## Findings

**P2 resolved · Overview after Back to findings.** In the first Electron capture, the selected
row offered “Check the page again” even though the same image was still present. It cost the
user a redundant audit. Overview now checks the live match when restored. It displays
“Show on page” for a unique match and requests a new audit when the target changes.
The [return capture](docs/ui-reference/browser-perspectives/qa/more.webp) and
`margin-rechecks-on-return` cover both outcomes. The final run had no page or console errors.

**P2 resolved · macOS Chrome Row.** On macOS 27 the wider traffic lights initially occupied
100 × 54 DIP, moving Back six pixels right and leaving the controls one pixel above center.
Frost checks the native overlay and adjusts the insets for this geometry only. The post-fix
`chrome-row-is-the-title-bar` check measured the intended 94 × 56 DIP zone. The narrow-window
and keyboard navigation checks also passed.

**P2 fixed in code · Windows caption buttons.** Main previously followed the OS even after
the user picked a different theme. The sending window now receives the matching caption
palette. On Windows, `theme-matches-window-controls` checks the native call when switching
to Dark, Light and back to System. Forced colors temporarily take precedence without
overwriting the saved preference. Checking the visible result with a Windows contrast theme
is a separate manual step.

No P0, P1 or P2 design findings remain in the tested states.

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
the virtual display.

On an Apple silicon Mac with motion enabled at the same viewport size, all 400 frame samples
held the Page Card in place. The median DOM update took 1.6 ms and p95 took 2.0 ms. The
95th percentile frame interval was 6.8 ms. No interval exceeded 33.4 ms. These are renderer
timings from a local fixture. They do not measure input-to-display latency. A keyboard-only
pass also confirmed that Enter opens the finding, Tab reaches the copy and inspect actions,
and Back to findings returns focus to the original row.

- The final Linux unit results were 3,416 desktop, 347 SEO core and 184 IPC contract tests
  passed, with three desktop tests skipped. The account loopback timeout test failed under
  load once, then passed in isolation and in a complete rerun of all 391 desktop test files.
  The desktop and IPC type checks passed. Semgrep reported zero findings and
  Electronegativity reported only the nine accepted findings.
- The initial implementation passed 93 distinct Linux Electron checks across runs, including
  Quick open, narrow Agent Panel behavior, live target loss and external URL handling. After
  the native changes, 15 App Settings checks passed on Linux. The Windows-only check was skipped.
  On macOS, 22 targeted Electron checks and 133 unit tests passed. A full browser relaunch
  restored the theme. The site's color scheme, document and scroll position survived switching
  themes on both platforms.
- The committed CI screenshots failed locally in 39 groups. A controlled comparison rendered
  49 states in both themes from the unchanged `dff9c2f0` build and Margin on the same Linux
  host. **90 of 98 images matched byte for byte.** The remaining eight
  are Overview, narrow Overview and the top and lower App Settings captures in both themes.
  The Error View initially inherited a different SEO Panel after a failed test restarted
  its worker. Replaying Permission Prompt Bar and Error View together matched all four images.
  After the native fixes, six of the eight local captures matched the first Margin build
  exactly. The two others varied by 1 and 529 pixels, both below the suite's 0.2% threshold.
- The [Linux capture run](https://github.com/SnowOpsHQ/frost/actions/runs/48982644024)
  produced the eight requested baselines. Only the check for missing committed images failed,
  as expected. In Light and Dark, the regular and narrow Overview captures show the findings
  above the scores. The Theme control stays in the App Settings header at both scroll positions.
  Comparing the old and new images also showed minor pixel differences along the edges of
  the active tab and SEO Rail icons. Neither moved.

## Implementation checklist

- [x] Check System, Light and Dark in App Settings, including relaunch, forced colors and unavailable storage.
- [x] Verify selection, inspection, return, explicit scroll, stale images and reduced motion.
- [x] Verify the SEO Rail stays available while the Agent Panel temporarily folds the SEO Sheet.
- [x] Refresh the eight intended screenshots using the [Linux CI procedure](specs/visual-baseline.feature.md#baseline-procedure).
  Local screenshots were excluded from the baseline directory.
- [x] Verify the native macOS controls and sample renderer frame pacing on physical hardware.
- [ ] Visually check Windows caption buttons with contrast themes and listen to screen reader output.

Local design QA final result: passed
