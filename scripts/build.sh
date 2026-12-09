#!/usr/bin/env bash
# Builds the installable app.
#   macOS: a universal (Apple silicon + Intel) .app and .dmg, in
#          target/universal-apple-darwin/release/bundle/
#   other: the host's default bundles, in target/release/bundle/
# The app is not signed or notarized, so a Mac that downloaded it must clear the quarantine flag:
#   xattr -dr com.apple.quarantine /Applications/ngytree.app
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm --dir apps install --frozen-lockfile

if [[ "$(uname)" == "Darwin" ]]; then
  rustup target add aarch64-apple-darwin x86_64-apple-darwin
  # CI=true makes Tauri skip the AppleScript that styles the .dmg window. Without it the build
  # fails with "Finder got an error: AppleEvent timed out" unless Terminal may control Finder.
  CI=true pnpm --dir apps tauri build --target universal-apple-darwin --bundles app,dmg
else
  pnpm --dir apps tauri build
fi
