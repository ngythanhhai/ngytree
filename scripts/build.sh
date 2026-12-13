#!/usr/bin/env bash
# Builds the installable app.
#   macOS: a universal (Apple silicon + Intel) .app and .dmg, in
#          target/universal-apple-darwin/release/bundle/
#   other: the host's default bundles, in target/release/bundle/
#
# Signing and notarizing (macOS). Without these four variables the app is not signed, and a Mac
# that downloaded it must clear the quarantine flag:
#   xattr -dr com.apple.quarantine /Applications/NgyTree.app
# With them, Tauri signs the app with the hardened runtime, notarizes it with Apple and staples
# the ticket, so it opens on any Mac with no warning:
#   export APPLE_SIGNING_IDENTITY="Developer ID Application: <Name> (<TEAM_ID>)"
#   export APPLE_ID="<apple id>"
#   export APPLE_PASSWORD="<app-specific password>"
#   export APPLE_TEAM_ID="<TEAM_ID>"
set -euo pipefail
cd "$(dirname "$0")/.."

# A signing identity without notarization credentials would produce an app that Gatekeeper still
# rejects, so stop before the long build instead of after it.
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  : "${APPLE_ID:?APPLE_ID is needed to notarize}"
  : "${APPLE_PASSWORD:?APPLE_PASSWORD (an app-specific password) is needed to notarize}"
  : "${APPLE_TEAM_ID:?APPLE_TEAM_ID is needed to notarize}"
  echo "Signing as: $APPLE_SIGNING_IDENTITY"
else
  echo "APPLE_SIGNING_IDENTITY is not set: building an unsigned app."
fi

# Keep the build machine's paths out of the binary. Without this, panic messages and debug strings
# carry the home directory (so the user name) and the location of the cargo registry.
export RUSTFLAGS="${RUSTFLAGS:-} \
  --remap-path-prefix=$PWD=/ngytree \
  --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo \
  --remap-path-prefix=${RUSTUP_HOME:-$HOME/.rustup}=/rustup"

pnpm --dir apps install --frozen-lockfile

if [[ "$(uname)" == "Darwin" ]]; then
  rustup target add aarch64-apple-darwin x86_64-apple-darwin
  # CI=true makes Tauri skip the AppleScript that styles the .dmg window. Without it the build
  # fails with "Finder got an error: AppleEvent timed out" unless Terminal may control Finder.
  CI=true pnpm --dir apps tauri build --target universal-apple-darwin --bundles app,dmg
else
  pnpm --dir apps tauri build
fi
