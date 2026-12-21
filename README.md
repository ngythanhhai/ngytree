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

The app inside a release `.dmg` is signed and notarized, so it opens without a warning. An app you build yourself is not signed unless you set the variables below. If macOS refuses to open an unsigned one that you copied from another machine or downloaded, clear the quarantine flag once:

```sh
xattr -dr com.apple.quarantine /Applications/NgyTree.app
```

A `.dmg` built on your own machine usually opens without this step.

## Keep folder permissions between builds

An app built without a signing identity gets a new identity on every build, so macOS forgets that you allowed it to open Documents, Desktop or Downloads and asks again. Sign it with a self-signed certificate and macOS asks only once. No Apple Developer account is needed, but the app still only suits your own Mac.

Create the certificate once: Keychain Access, menu Certificate Assistant, Create a Certificate. Name `NgyTree Dev`, Identity Type `Self Signed Root`, Certificate Type `Code Signing`, tick Let me override defaults and set Validity Period to 3650 days (the default is one year, and a new certificate means allowing every folder again). Any self-signed Code Signing certificate you already have works too. Then build with its name:

```sh
APPLE_SIGNING_IDENTITY="NgyTree Dev" ./scripts/build.sh
```

The script signs the app and the `.dmg` but never notarizes them. Reinstall the app from the new `.dmg`. The first time you switch from an unsigned build, or to another certificate, clear the old permissions and allow them once more:

```sh
tccutil reset All dev.ngyth.ngytree
```

## Sign and notarize a release

You need an Apple Developer account, a **Developer ID Application** certificate in your Keychain and an app-specific password. Set these, then run `./scripts/build.sh`:

```sh
export APPLE_SIGNING_IDENTITY="Developer ID Application: <Name> (<TEAM_ID>)"
export APPLE_ID="<apple id>"
export APPLE_PASSWORD="<app-specific password>"
export APPLE_TEAM_ID="<TEAM_ID>"
```

The script stops early if the identity is a Developer ID certificate and one of the other three is missing. An App Store Connect API key (`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`) can replace the last three. Tauri then signs the app with the hardened runtime, notarizes it with Apple and staples the ticket to the `.app`. The `.dmg` that holds it is signed; whether Tauri also notarizes the `.dmg` itself has not been confirmed. Check the result on the app, and run the last command on the `.dmg` too once you have built a real release:

```sh
codesign --verify --deep --strict --verbose=2 \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
spctl --assess --type execute --verbose \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
xcrun stapler validate \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
```

## Check before pushing

```sh
./scripts/check.sh
```

Runs the frontend typecheck, build and tests, then Rust format, clippy and tests.

## License

NgyTree is source-available under the [Functional Source License, 1.1, MIT Future License](LICENSE) (FSL-1.1-MIT). You may read, run, modify and share it for any purpose except a Competing Use: offering it, or something substantially similar, as a commercial product or service. Each version becomes plain MIT two years after its release.
