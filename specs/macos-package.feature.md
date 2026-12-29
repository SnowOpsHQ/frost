# Feature: macOS package (Apple Silicon)

Spec: `specs/macos-package.spec.ts`. Design doc §1 (macOS-first). Phase 0 Task 6.
Config tests: `apps/desktop/src/__tests__/forge-config.test.ts` (Linux and macOS, every CI run).
Workflow tests: `apps/desktop/src/__tests__/platform-workflows.test.ts` (same runs).
Bundle checks: `apps/desktop/scripts/verify-mac-package.mjs` (macOS only; run by the
`package-macos` job of `.github/workflows/ci.yml` after `make:mac`, and by hand on a Mac). Each scenario maps to one
named test or check.

Build: `pnpm make:mac` (= `electron-forge make --platform darwin --arch arm64` in `@app/desktop`),
then `node apps/desktop/scripts/verify-mac-package.mjs`.

## Local distribution on an Apple Silicon Mac
- **Scenario: signed-build-requires-developer-id** — `pnpm sign:mac` packages a local app with
  hardened runtime and the full `APPLE_SIGNING_IDENTITY` (Developer ID Application with team ID).
  No upload or makers. Both this command and `pnpm release:mac` must fail on missing or invalid
  identity, never fall back to ad-hoc. Ordinary `make:mac` keeps the behavior below.
- **Scenario: release-requires-notary-profile** — `pnpm release:mac` requires a nonblank
  `APPLE_NOTARY_PROFILE` for notarytool. Forge signs, notarizes and staples the app before making
  the ZIP and DMG. The profile supplies authentication without passing a password to Forge.
- **Scenario: release-signs-and-notarizes-dmg** — on release only, sign the finished DMG with
  the same identity and secure timestamp, then submit it to Apple and staple its ticket.
  Fail on missing or ambiguous DMG, signing failure or failed notarization.
- **Scenario: release-verifies-downloads** — the release command ends with `verify:mac --release`.
  Require strict signatures from the requested Developer ID and team, secure timestamps, hardened
  runtime (apps), valid stapled tickets and Gatekeeper acceptance on the built app, both extracted
  apps and DMG itself. Reject ad-hoc, unknown signers, missing tickets and failed assessments.

## Forge configuration (`forge-config.test.ts`)
- **Scenario: identifies-the-mac-bundle** — `packagerConfig` sets `name` = `MAC_PRODUCT_NAME`,
  `executableName` = `MAC_EXECUTABLE_NAME`, `appBundleId` = `MAC_BUNDLE_ID`, `appCategoryType` =
  `MAC_APP_CATEGORY`, `darwinDarkModeSupport: true` and an ASAR with `asar: { unpack: PACKAGED_ASAR_UNPACK }`
  (unpacking only native files: libSQL's prebuild, `sync-package.feature.md`, and the intent
  runtime's binding and library, `intent-classifier.feature.md`, Packaging); `package.json#productName`
  is `MAC_PRODUCT_NAME`.
- **Scenario: mac-icon-small-sizes** — the app and DMG share a native macOS icon compiled with
  `iconutil` from the original Crystal Prism artwork. The 16×16 and 32×32 standard-resolution
  slots must avoid PNG payloads that macOS renders as noise. Preserve the Retina sizes and
  the 1024×1024 artwork. On a Mac, check the decoded small icons against the source images.
- **Scenario: flips-the-spec-fuses** — the FusesPlugin config holds exactly `PACKAGED_FUSES`.
- **Scenario: ad-hoc-signs-when-unsigned** — in ordinary builds without the full `MAC_SIGNING_ENV` set (each variable
  missing or empty in turn), there is no `osxSign` / `osxNotarize`, and the fuse flip resets the
  ad-hoc signature (`resetAdHocDarwinSignature: true`; Apple Silicon kills arm64 code whose
  signature no longer matches; explicit even though the hook below re-seals everything, so the
  binary is never left with a broken signature mid-package). After packaging, the `postPackage` hook re-seals the finished
  darwin `.app` ad-hoc (`codesign --sign - --force --deep --preserve-metadata=…`), because Packager
  rewrites Info.plist after the fuse flip; it does nothing for linux or when signing for real.
- **Scenario: warns-on-partial-signing-env** — when some but not all `MAC_SIGNING_ENV` variables
  are set (non-empty), `console.warn` names the missing ones and the build is still ad-hoc; no
  warning when none or all of them are set.
- **Scenario: signs-and-notarizes-when-configured** — with every `MAC_SIGNING_ENV` variable set,
  `osxSign.identity` is `APPLE_SIGNING_IDENTITY` and `osxNotarize` carries `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`; the fuse flip does not ad-hoc sign.
- **Scenario: makes-zip-and-dmg** — the darwin makers are exactly `zip` (darwin + linux) and `dmg`
  (darwin only, format `MAC_DMG_FORMAT`); the Linux makers are in `linux-package.feature.md`.
- **Scenario: linux-build-unaffected** — `@app/desktop`'s `build` script is still
  `electron-forge package` (the Linux CI gate), the DMG maker never targets linux, and
  `make:mac` targets darwin for exactly `MAC_ARCHS`.

## Built bundle (`verify-mac-package.mjs`, on macOS)
Every check prints `PASS <name>` or `FAIL <name>: <reason>`; any failure exits non-zero.
- **Scenario: bundle-identity** — `out/<macArtifacts().app>` exists; its Info.plist has
  `CFBundleIdentifier` = `MAC_BUNDLE_ID`, `CFBundleName` and `CFBundleDisplayName` =
  `MAC_PRODUCT_NAME`, `CFBundleExecutable` = `MAC_EXECUTABLE_NAME`, `LSApplicationCategoryType` =
  `MAC_APP_CATEGORY`, `NSRequiresAquaSystemAppearance` = false (dark mode), a
  `MAC_MINIMUM_SYSTEM_VERSION_KEY`, and `CFBundleShortVersionString` = `package.json#version`.
- **Scenario: bundle-arch** — `Contents/MacOS/<executable>` is a Mach-O for exactly the requested
  arch (`lipo -archs`).
- **Scenario: signature-verifies** — `codesign --verify --deep --strict` passes on the `.app`.
  The signing mode is read from the bundle, not the environment: `codesign -dv` reporting
  `Signature=adhoc` means ad-hoc, only a Developer ID Application authority qualifies as Developer ID.
- **Scenario: entitlements-as-specified** — `codesign -d --entitlements - --xml` on the `.app`:
  ad-hoc → no entitlements at all (empty, no keys); Developer ID → exactly `MAC_ENTITLEMENTS`.
- **Scenario: fuses-read-back** — `@electron/fuses` reads the packaged app's fuse wire and every
  `PACKAGED_FUSES` entry has its configured state.
- **libSQL** (`sync-package.feature.md`): `unpacked-allowlist`, `asar-node-modules-allowlist` and
  `libsql-loads` run on `Contents/Resources` with target `darwin-<arch>`. `libsql-loads` compares
  against the framework's Electron version. `unpacked-allowlist` checks only which files are
  unpacked, because signing may rewrite the prebuild after the asar header recorded it. Its bytes
  are covered by the bundle seal instead (`signature-verifies`, `codesign --verify --deep --strict`).
- **Scenario: launches-and-stays-alive** — the packaged executable, started with no arguments
  other than a fresh throwaway `--user-data-dir` (so a running installed frost, which holds the
  single-instance lock on the default profile, cannot make it hand over and exit), is still running
  after `MAC_LAUNCH_ALIVE_MS` (then it is terminated). Every launch in these checks uses its own
  throwaway profile.
- **Scenario: refuses-remote-debugging** — started, one at a time, with `--<name>=0` and `--<name>`
  for every `PACKAGED_FORBIDDEN_SWITCHES` name, and with `--inspect=0` (`PACKAGED_FORBIDDEN_ARGV`),
  it exits with code 1 and its stderr contains `PACKAGED_DEBUG_REFUSAL`
  (`security-policy.spec.ts`).
- **Scenario: intent-runtime-loads** — `Contents/Resources/app.asar.unpacked` holds the darwin
  binaries of `onnxruntime-node` for the arch (`intent-runtime.ts`, `INTENT_NATIVE_FILES`), and the
  packaged executable started with `--frost-intent-selftest` (`intent-classifier.spec.ts`) forks
  the intent utility process, loads ONNX Runtime and runs its built-in model there, prints
  `INTENT_SELFTEST_OK` with `env isolated` (the process does not see `INTENT_ENV_CANARY`, set in
  main's environment) to stderr and exits 0 within `INTENT_LIMITS.selftestTimeoutMs` (with a fresh
  throwaway profile, opening no window).
- **Scenario: zip-and-dmg-produced** — `macArtifacts().zip` and `.dmg` exist and are non-empty;
  `hdiutil imageinfo` reports the DMG format `MAC_DMG_FORMAT`.
- **Scenario: zip-app-verifies** — the published zip, unpacked with `ditto -x -k` into a temporary
  directory, holds `<MAC_PRODUCT_NAME>.app`, and `codesign --verify --deep --strict` passes on it
  (the temporary directory is always removed).
- **Scenario: dmg-app-verifies** — the published dmg, mounted with
  `hdiutil attach -readonly -nobrowse -mountpoint <tmp>`, holds `<MAC_PRODUCT_NAME>.app`, and
  `codesign --verify --deep --strict` passes on it; the image is always detached afterwards.

## CI (`.github/workflows/ci.yml`, job `package-macos`)
Checked by `platform-workflows.test.ts` (the named test below), by actionlint (the pipeline's
`Gate: actionlint`) and by the workflow runs themselves. The job runs whenever the pipeline selects
all platforms (`ci-pipeline.feature.md`), including every `v*` tag push.
The unit tests and the e2e (a real macOS window) run in
the pipeline's `unit` and `e2e` jobs on the same image.
- **Scenario: macos-ci-job** — job `package-macos` (`Package · macOS arm64`) on the runner of the plan's macOS jobs
  (`ci-pipeline.spec.ts`, `CI_MACOS_HOSTS`: macOS 15 on Apple Silicon on either host)
  (arm64): the shared setup (frozen-lockfile install), `make:mac` (which packages the app itself),
  `verify:mac`, then uploads the zip and dmg as `frost-macos-arm64` (14 days) only if `verify:mac`
  succeeded. `make:mac` is run a second time only when the first failed with
  `hdiutil: detach failed` (the DMG maker now and then cannot unmount its temporary volume on the
  runner), once, with a warning on the run; any other failure, and a second such failure, fails
  the job. No signing secret reaches the job. The upload no longer waits for the e2e, which runs
  in other jobs: use a run's artifacts only when its `ci-passed` check succeeded.

## GitHub release signing (`ci-pipeline.feature.md`, `signed-macos-release`)
- **Scenario: release-uses-temporary-keychain** — when `APPLE_NOTARY_KEYCHAIN` is provided,
  pass its path alongside the profile for both notarization requests. When absent, retain the
  local profile lookup. The CI runner imports just the Developer ID identity into a temporary
  Keychain. Neither the PKCS#12 inputs nor raw notarization credentials reach Forge.
- **Scenario: signing-keychain-cleanup** — remove temporary signing files and the Keychain
  and restore the previous search list even if signing fails. Never fall back to ad-hoc.

## Follow-ups (not in this task)
- x64 / universal builds
  (design doc Phase 7).
