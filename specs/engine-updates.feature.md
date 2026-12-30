# Feature: Ship Chromium fixes through Electron and signed frost releases

Extends the Phase 7 update client and Phase 11 Help. The protected release steps in
`apps/desktop/README.md` still apply. The update key stays on the maintainer's machine.

## Engine maintenance

- **engine-dependency** — Pin the desktop and IPC workspace to one identical stable Electron
  version, at least 45.8.3 for its memory-safety fixes on Chromium 156.0.8078.159.
  Dependabot checks the root pnpm workspace for Electron
  every calendar day, including weekends. A change to either pin or the lockfile always runs
  gating unit, end-to-end and package checks on Linux, macOS and Windows.
- **engine-watch** — A read-only scheduled job checks the public feed against the latest
  release and flags stale signatures and outstanding stable Electron upgrades. Compare the
  previously shipped engine with the tag, even when main already has the upgrade. A broken
  feed must not suppress other channel checks or engine lag reports. Report the
  upstream date and elapsed hours. Triage immediately, aim to publish applicable critical fixes
  within 24 hours and escalate by 48 hours. Ship independently of feature work, using the same
  reviewed tag, signing and publication process. The job reads the GitHub API with its own
  read-only token, because the anonymous rate limit is shared by everyone on the runner's
  address. The token goes to `https://api.github.com` only. Without one (a maintainer's machine)
  the script reads anonymously.

## Publishing

- **release-notes-match-current-tag** — Version 0.1.0-alpha.4 is the first release with
  automatic update checks enabled. Explain the one-time manual upgrade from alpha.3 and
  earlier, how to check for updates, and when a restart is needed. Keep alpha.3 in Changelog.
- **release-feed** — Generate an unsigned, reviewable manifest only for the public release
  matching the website version. Match asset names, URLs, sizes, GitHub digests and published
  checksums. Include the macOS zip, AppImage, Debian package and Windows installer. Starting
  with 0.1.0-alpha.4 also require the verified full Squirrel package for Windows updates.
  Desktop CI must verify the published feed against website release metadata using only the
  workspace install, without installing Astro. Sign locally with the existing Ed25519 signer.
  Critical releases set minimumVersion to the fixed version. Renew before expiry. Check the signature and compare the deployed feed
  with the reviewed bytes. A prerelease cannot replace the stable feed.
- **channel-renewal** — Check every active feed, even while a newer preview is out. Allow
  renewal of either. Stable tracks the highest public stable version. Preview tracks the
  highest public version including stable, so prerelease users can graduate without a downgrade.
- **packaged-feed** — Packaged builds use the frost website by default. Keep the explicit
  HTTPS override, allow an empty override to disable checks, and leave development offline
  by default. Stable builds use a separate channel. No new trust keys or renderer networking.

## Applying updates

- **stage-check-failure-is-not-an-install-failure** — Staging reads the download again. If its size or digest is not the
  signed one any more (`UpdateChangedError`), the update fails as `hash-mismatch`, the file is deleted (`deleted` says whether that worked) and staging stays
  available; only a failure after that check is `install-failed`.
- **stage-verified-only** — Automatic checks may download and stage an eligible packaged
  update when enabled. Manual checks, disabled checks, unsupported installs and development
  builds retain the explicit download step. No forced restart. Never pass a remote URL,
  an unverified download, or a renderer-selected path to a native installer.
- **native-handoff** — For macOS and installed Squirrel Windows builds, serve only verified
  bytes to Electron's native updater over a temporary, randomly addressed loopback endpoint.
  Resolve Windows RELEASES and package URLs relative to the private feed directory.
  Bind only to loopback and close after staging, error, cancellation or timeout. Only native
  confirmation permits Restart to update. Retain manual recovery for unsupported packages.
- **appimage-replacement** — For a user-owned, mounted frost AppImage, verify a sibling
  temporary copy and atomically replace the original on the same filesystem. Preserve the
  running session until a normal restart or user action. Never elevate or overwrite symlinks.
  System packages use their matching manual installer. Manual AppImage recovery instructs the
  user to move the file out of temporary storage and make it executable before launching.
- **appimage-relaunch** — After the user chooses Restart to update, let the session finish
  saving and release the profile lock before starting the replacement AppImage exactly once.
  Launch its absolute path directly, without a shell or inherited command-line arguments.
  The new process must be able to mount the image and restore the open tabs. A failed launch
  leaves the updated file available to open manually.
- **about-engine** — Help (and the macOS application menu) and the Command Palette open an
  About frost Help sheet. With the last window closed on macOS, reopen a window and deliver
  the request after its Help subscription initializes. Show the actual app, Electron and Chromium versions, check status,
  a Check for Updates button, automatic check preferences and available download/restart
  actions, even after an Update Notice was dismissed. Only the sender-guarded service
  supplies state and takes actions. The checkbox reflects the saved preference once main
  finishes writing, including on a slow disk.
