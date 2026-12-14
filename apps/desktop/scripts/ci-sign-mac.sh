#!/bin/bash
# GitHub-hosted macOS release job only. See specs/macos-package.feature.md.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${MAC_CERTIFICATE_P12_BASE64:?}" "${MAC_CERTIFICATE_PASSWORD:?}"
: "${APPLE_SIGNING_IDENTITY:?}" "${APPLE_ID:?}" "${APPLE_TEAM_ID:?}" "${APPLE_APP_SPECIFIC_PASSWORD:?}"
[[ "$APPLE_SIGNING_IDENTITY" == "Developer ID Application: "*" ($APPLE_TEAM_ID)" ]] || {
  echo 'Expected a Developer ID Application identity for APPLE_TEAM_ID' >&2
  exit 1
}

# Bash 3 on macOS has no mapfile. Keep spaces in user Keychain paths.
search_list=$(security list-keychains -d user | sed -E 's/^[[:space:]]*"//;s/"[[:space:]]*$//')
previous=()
while IFS= read -r item; do previous+=("$item"); done <<< "$search_list"
work=$(mktemp -d "$RUNNER_TEMP/frost-sign.XXXXXXXX")
keychain="$work/signing.keychain-db"
cleanup() {
  local status=$?
  if [[ -f "$keychain" ]]; then
    security list-keychains -d user -s "${previous[@]}" || status=1
    security delete-keychain "$keychain" || status=1
  fi
  rm -rf "$work" || status=1
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 10800 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security list-keychains -d user -s "$keychain" "${previous[@]}"
printf '%s' "$MAC_CERTIFICATE_P12_BASE64" | tr -d '\r\n' | openssl base64 -d -A > "$work/signing.p12"
security import "$work/signing.p12" -k "$keychain" -P "$MAC_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
rm "$work/signing.p12"
unset MAC_CERTIFICATE_P12_BASE64 MAC_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
unset password
security find-identity -v -p codesigning "$keychain" | grep -F "\"$APPLE_SIGNING_IDENTITY\"" >/dev/null

export APPLE_NOTARY_PROFILE=frost-ci APPLE_NOTARY_KEYCHAIN="$keychain"
xcrun notarytool store-credentials "$APPLE_NOTARY_PROFILE" --keychain "$keychain" \
  --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --validate
unset APPLE_ID APPLE_TEAM_ID APPLE_APP_SPECIFIC_PASSWORD

# Stage the signed downloads. The caller verifies them after the Keychain is removed.
umask 022
FROST_MAC_BUILD=release pnpm make:mac
