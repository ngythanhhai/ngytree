# NgyTree

A desktop workspace for working with coding agents: several repos in one window, each with its own file tree, editor and diff, terminal sessions and Claude Code chat timeline. Built with Tauri v2 (Rust backend, React frontend).

Vietnamese version: [README_vi.md](README_vi.md)

## Requirements

- macOS 10.15 or later (the primary target; Windows and Linux are untested)
- Xcode command line tools: `xcode-select --install`
- Rust via [rustup](https://rustup.rs) (1.85 or later, for edition 2024)
- Node.js (current LTS or later) and pnpm 10.x
- Git 2.5 or later

More detail in [docs/knowledge/system.md](docs/knowledge/system.md).

## Run in development

```sh
pnpm --dir apps install
pnpm --dir apps tauri dev
```

## Build the app

```sh
./scripts/build.sh
```

On macOS this builds a universal app (Apple silicon and Intel) and a `.dmg`. It takes a few minutes the first time.

| Output | Path |
|---|---|
| App | `target/universal-apple-darwin/release/bundle/macos/NgyTree.app` |
| Disk image | `target/universal-apple-darwin/release/bundle/dmg/NgyTree_<version>_universal.dmg` |

`<version>` is the version in the root `Cargo.toml` (for example `NgyTree_1.0.0_universal.dmg`).

On other systems the script runs the default `tauri build`; the bundles go to `target/release/bundle/`.

## Install

Open the `.dmg` and drag `NgyTree.app` into the `Applications` folder. The installed app lives at:

```text
/Applications/NgyTree.app
```

The app is not signed or notarized. If macOS refuses to open it after you copied the `.dmg` from another machine or downloaded it, clear the quarantine flag once:

```sh
xattr -dr com.apple.quarantine /Applications/NgyTree.app
```

A `.dmg` built on your own machine usually opens without this step.

## Check before pushing

```sh
./scripts/check.sh
```

Runs the frontend typecheck, build and tests, then Rust format, clippy and tests.

## License

NgyTree is source-available under the [Functional Source License, 1.1, MIT Future License](LICENSE) (FSL-1.1-MIT). You may read, run, modify and share it for any purpose except a Competing Use: offering it, or something substantially similar, as a commercial product or service. Each version becomes plain MIT two years after its release.
