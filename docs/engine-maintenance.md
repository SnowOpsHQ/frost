# Shipping Chromium fixes

frost bundles Chromium through Electron. Updating Chrome or the system browser leaves that copy
unchanged. Maintainers ship a new frost release for each engine update. The app can then stage it
for the next restart. Users of 0.1.0-alpha.3 and earlier need to install the first release with
this updater by hand.

## Detect and triage

Dependabot checks both Electron pins daily at 05:17 UTC, including weekends. **Browser engine
maintenance** runs at 05:41 and 17:41 UTC and on demand. This read-only Actions job checks
the signed feeds against the website, GitHub assets and published checksums. It compares the
Electron version in each shipped tag's lockfile with npm's stable release. A merged dependency
PR alone cannot clear an alert.

The release maintainer should watch for failed runs. Investigate any mismatch or feed with less
than 14 days remaining. The job warns on a newer Electron release and fails once it is 24 hours
old. Age alone cannot establish severity. Check the [Electron release notes](https://releases.electronjs.org/),
[security advisories](https://github.com/electron/electron/security/advisories) and
[Chrome security releases](https://chromereleases.googleblog.com/) for affected versions,
backports and known exploitation. If a Chromium fix is pending in Electron, track the upstream
release and ship the first verified applicable fix.

## Release an engine patch

1. Triage immediately. Aim to publish critical fixes within 24 hours of Electron shipping
   the fix. Escalate any delay to the release owner by 48 hours. Keep the patch independent
   of feature work. Defer or revert unready changes through review before tagging main.
2. Review the dependency PR, or change the exact Electron versions in `apps/desktop/package.json`
   and `packages/ipc-contract/package.json` together and run `pnpm install --no-frozen-lockfile`.
   Review the lockfile, upstream breaking changes and changes to native module support.
3. Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm test`, `pnpm --filter @app/desktop build`
   and `pnpm --filter @app/desktop test:e2e update.e2e.ts browse-guard.e2e.ts ipc.e2e.ts`.
   Require the full Linux, Windows and macOS checks, including sandbox, IPC and packaging.
4. Bump frost's version and record the engine versions and fixes in the release notes. Follow
   [Releasing from GitHub Actions](../apps/desktop/README.md#releasing-from-github-actions)
   through review, protected signing, verification and publication. Keep prereleases marked.
   Confirm the full Windows NuGet package is included alongside the six downloads.
5. Publish the signed feeds below with the [website update](../website/README.md#update-a-download).
   Record the upstream release time, frost release tag, live verification and any exception in
   the release PR. A bad release needs a higher fixed version. Clients reject rollbacks.

## Prepare, sign and renew a feed

After publishing, set the website version to the newest published release. From the repository
root on a trusted checkout with dependencies installed, prepare a manifest outside the repository.

```sh
manifest=$(mktemp)
node scripts/engine-updates.mjs --prepare > "$manifest"
cat "$manifest"
```

For a critical fix add `--critical` to the prepare command. This sets the minimum version to
the fixed release, removes Skip for older clients and still leaves restart to the user. Review
the version, title, issuance time, expiry, rollout, minimum version, URLs, sizes and SHA-256
values against the verified release. Keep any applicable minimum version on later releases
and renewals. The alpha.3 bootstrap feed is the only release without a full Squirrel package.

The default target follows the newest publication. Use `--channel preview` or `--channel stable`
with `--prepare` to renew a specific feed. Preview follows the highest published version, including
stable releases. Stable follows the highest stable version only. When both refer to the same
version, publish the same signed bytes at both paths. Never put a prerelease on stable.

Sign locally. Set `FROST_UPDATE_SIGNING_KEY` to the private PEM file outside this checkout for
the signer alone. Never put the key in the repository, the website or a CI job. For preview run

```sh
FROST_UPDATE_SIGNING_KEY="$key_path" node scripts/sign-update-manifest.mjs "$manifest" \
  --out website/public/updates/preview.json --force
node scripts/engine-updates.mjs
(cd website && npm run check:release && npm run ci)
```

For stable use `stable.json` and update preview too if appropriate before verifying. Commit only
the public envelopes and website changes. After the reviewed website PR deploys, run

```sh
git fetch origin --tags
node scripts/engine-updates.mjs --watch
(cd website && npm run check:release -- --live)
```

The live check compares each deployed feed byte for byte and reports engine lag separately.
Renew before the 90-day expiry even when the version has not changed. Use a later issuance time
and the same verified assets. An expired feed cannot authorize a download.

## Installed smoke checks

On disposable installations of the previous updater-enabled release, check the Apple silicon
app in Applications, the x64 Windows per-user installer and a writable mounted x64 AppImage.
Confirm a scheduled update preserves open tabs and offers **Restart to update**. After restart
check **Help → About frost** against the release and verify session restoration. With automatic
checks off, confirm a manual check waits for Download. On Debian and portable Windows confirm
**Show file** reveals the correct installer. If staging fails, check again for the manual package.
