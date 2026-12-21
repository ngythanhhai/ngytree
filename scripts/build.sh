#!/usr/bin/env bash
# Builds the installable app.
#   macOS: a universal (Apple silicon + Intel) .app and .dmg, in
#          target/universal-apple-darwin/release/bundle/
#   other: the host's default bundles, in target/release/bundle/
#
# Signing and notarizing (macOS). Without a signing identity the app is not signed, and a Mac that
# downloaded it must clear the quarantine flag:
#   xattr -dr com.apple.quarantine /Applications/NgyTree.app
# With these four variables, Tauri signs the app with the hardened runtime, notarizes it with Apple
# and staples the ticket to the .app, so it opens on any Mac with no warning:
#   export APPLE_SIGNING_IDENTITY="Developer ID Application: <Name> (<TEAM_ID>)"
#   export APPLE_ID="<apple id>"
#   export APPLE_PASSWORD="<app-specific password>"
#   export APPLE_TEAM_ID="<TEAM_ID>"
# An App Store Connect API key works instead of the last three: APPLE_API_ISSUER, APPLE_API_KEY and
# APPLE_API_KEY_PATH.
#
# Signing for this Mac only (no Apple Developer account). An ad-hoc or unsigned build gets a new
# identity on every build, so macOS forgets the folder permissions (Documents, Desktop, ...) granted
# to the previous one and asks again. Signed with a self-signed Code Signing certificate from the
# Keychain, the app keeps one identity across builds and macOS asks only once:
#   export APPLE_SIGNING_IDENTITY="NgyTree Dev"
# A certificate whose name does not start with "Developer ID Application" is signed with only,
# never notarized.
set -euo pipefail
cd "$(dirname "$0")/.."

# Keep the build machine's paths out of the binary. Without this, panic messages and debug strings
# carry the home directory (so the user name) and the location of the cargo registry. Cargo splits
# RUSTFLAGS on spaces, so the flags go through CARGO_ENCODED_RUSTFLAGS, which splits on \x1f and
# survives a space in a path. Flags already in RUSTFLAGS are kept. pwd -P resolves symlinks, as
# rustc sees the real path.
sep=$'\x1f'
flags="${CARGO_ENCODED_RUSTFLAGS:-}"
for flag in ${RUSTFLAGS:-}; do flags+="${flags:+$sep}$flag"; done
for map in "$(pwd -P)=/ngytree" "${CARGO_HOME:-$HOME/.cargo}=/cargo" "${RUSTUP_HOME:-$HOME/.rustup}=/rustup"; do
  flags+="${flags:+$sep}--remap-path-prefix=$map"
done
export CARGO_ENCODED_RUSTFLAGS="$flags"

pnpm --dir apps install --frozen-lockfile

if [[ "$(uname)" == "Darwin" ]]; then
  # Which certificate signs decides what the build needs. codesign takes the certificate's full
  # name, a part of it, or its SHA-1 hash, so look it up the same way and read its full name. Done
  # before the long build, so a typo stops it now and not at the signing step. Without -v:
  # find-identity lists a self-signed certificate as matching but not valid. The output is read
  # whole first, as grep -q under pipefail can fail on a SIGPIPE from security.
  # With APPLE_CERTIFICATE, Tauri imports the certificate itself at build time, so it is not in the
  # Keychain yet: trust the name as given.
  # "-" is an ad-hoc signature.
  identity="${APPLE_SIGNING_IDENTITY:-}"
  cert=""
  if [[ -n "$identity" && "$identity" != "-" ]]; then
    ids=$(security find-identity -p codesigning)
    match=$(grep -F -e "$identity" -e "$(tr '[:lower:]' '[:upper:]' <<<"$identity")" <<<"$ids" | head -n 1 || true)
    if [[ -n "$match" ]]; then
      cert=$(sed -E 's/^[^"]*"(.*)"[^"]*$/\1/' <<<"$match")
    elif [[ -n "${APPLE_CERTIFICATE:-}" ]]; then
      cert="$identity"
    else
      echo "No code signing certificate matching \"$identity\" in the Keychain." >&2
      exit 1
    fi
  fi

  if [[ "$cert" == "Developer ID Application"* ]]; then
    # Without notarization credentials the app would be signed but still rejected by Gatekeeper.
    if [[ -z "${APPLE_API_KEY:-}" ]]; then
      : "${APPLE_ID:?APPLE_ID is needed to notarize (or set APPLE_API_KEY, APPLE_API_ISSUER and APPLE_API_KEY_PATH)}"
      : "${APPLE_PASSWORD:?APPLE_PASSWORD (an app-specific password) is needed to notarize}"
      : "${APPLE_TEAM_ID:?APPLE_TEAM_ID is needed to notarize}"
    else
      : "${APPLE_API_ISSUER:?APPLE_API_ISSUER is needed with APPLE_API_KEY}"
      : "${APPLE_API_KEY_PATH:?APPLE_API_KEY_PATH is needed with APPLE_API_KEY}"
    fi
    echo "Signing as: $cert"
  elif [[ -n "$cert" ]]; then
    # A self-signed certificate. Apple rejects it for notarization, and Tauri notarizes whenever it
    # finds credentials, so drop any left in the environment.
    unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_PATH
    echo "Signing as: $cert (self-signed, this Mac only, not notarized)"
  else
    echo "No signing identity: building an app that is not notarized."
  fi

  rustup target add aarch64-apple-darwin x86_64-apple-darwin
  # CI=true makes Tauri skip the AppleScript that styles the .dmg window. Without it the build
  # fails with "Finder got an error: AppleEvent timed out" unless Terminal may control Finder.
  CI=true pnpm --dir apps tauri build --target universal-apple-darwin --bundles app,dmg
else
  pnpm --dir apps tauri build
fi
