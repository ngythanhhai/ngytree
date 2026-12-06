#!/usr/bin/env bash
# Full check: frontend typecheck + build, then Rust format, lint, test.
# Agents run this before pushing and before reporting a task as done.
set -euo pipefail
cd "$(dirname "$0")/.."

# Runs first: `pnpm build` writes apps/dist, which the Tauri crate needs to compile.
pnpm --dir apps build

cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
