# System Overview

NgyTree is a desktop app built on **Tauri v2**: a Rust backend and a web frontend rendered in the system webview.

## Requirements

### Supported OS

| OS | Minimum | Webview |
|---|---|---|
| macOS | 10.15 (Tauri v2 minimum); primary dev target | WKWebView (system) |
| Windows | 10 or later | WebView2 (preinstalled on Windows 11) |
| Linux | Distro that ships `webkit2gtk-4.1` | WebKitGTK 4.1 |

NgyTree is developed on macOS first. Windows and Linux are untested until noted otherwise.

### Toolchain

| Tool | Version | Notes |
|---|---|---|
| Rust (`rustc`, `cargo`) | 1.85 or later (edition 2024; Tauri v2 needs 1.77.2) | Install via `rustup`. Dev machine: 1.99.1 |
| Node.js | Current LTS or later | Dev machine: 26.12.1 |
| pnpm | 10.x | Dev machine: 10.11.1 |
| Tauri CLI | 2.x | `cargo install tauri-cli --version "^2"` or `@tauri-apps/cli` |
| Git | 2.5 or later (worktree support) | NgyTree shells out to or links against git. Dev machine: 2.47.1 |

Pin exact versions in `rust-toolchain.toml` and `package.json` (`engines`) once `apps/` has code, and update this table to match.

### Platform dependencies

macOS:

```sh
xcode-select --install
```

Linux (Debian/Ubuntu):

```sh
sudo apt install \
  libwebkit2gtk-4.1-dev \
  build-essential \
  curl wget file \
  libxdo-dev \
  libssl-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev
```

Windows: Microsoft C++ Build Tools (Desktop development with C++) and WebView2.

### Run

```sh
cd apps
pnpm install
pnpm tauri dev
```

Rust only (from the repo root):

```sh
cargo check
cargo test
```

## Repo layout

```
ngytree/
├── Cargo.toml          # Rust workspace
├── apps/               # Tauri project root
│   ├── package.json
│   ├── components.json # shadcn config
│   ├── src/            # frontend (FSD, see AGENTS.md)
│   └── src-tauri/      # Rust crate `ngytree`, Tauri glue only
├── crates/
│   ├── ngytree-core/   # core logic, no Tauri dependency
│   └── ngytree-shared/ # types/utilities shared across crates
├── docs/
├── scripts/
└── tests/
```

## Architecture

```
┌──────────────────────────────┐
│ Frontend (webview)           │
│ React + Tailwind CSS         │
│ shadcn/ui (Base UI)          │
└──────────────┬───────────────┘
               │ Tauri IPC (invoke / events)
┌──────────────▼───────────────┐
│ Backend (Rust, Tauri v2)     │
│ commands, state, services    │
└──────────────┬───────────────┘
               │
        OS / filesystem / git
```

## Stack

| Layer | Technology |
|---|---|
| App shell | Tauri v2 |
| Frontend styling | Tailwind CSS |
| Frontend components | shadcn/ui on Base UI primitives |
| Backend | Rust |
| Frontend ↔ backend | Tauri commands (`invoke`) and events |

## Frontend

- Styling uses Tailwind CSS v4 (`@tailwindcss/vite`, no `tailwind.config`). Theme tokens live in `apps/src/index.css`.
- UI components come from shadcn/ui, using the **Base UI** variant (not Radix) as the primitive layer. Components are copied into the repo and owned by the project. They live in `apps/src/shared/ui` and are added with `pnpm dlx shadcn@latest add <name>` (config in `apps/components.json`). Import with the `@/` alias (maps to `apps/src`).
- The frontend holds no privileged logic. Anything touching the filesystem, git, or processes goes through a Tauri command.
- The webview runs under a Content Security Policy (`app.security.csp` in `apps/src-tauri/tauri.conf.json`): scripts, workers, fonts and styles only from the app itself, no network besides Tauri IPC, no frames or plugins. Chat transcripts and files are untrusted text, and the policy keeps a slip in rendering them from running a script that could call Tauri commands.
  - `style-src` allows `'unsafe-inline'` because Monaco and xterm add `<style>` elements and `style` attributes at run time. When it serves `index.html`, Tauri adds a nonce to `style-src` for each `<style>` element in that file, and browsers ignore `'unsafe-inline'` next to a nonce. Today's `index.html` has none, but a build step that inlines one would break the editor and terminal styles, so `dangerousDisableAssetCspModification` turns that off for `style-src`. `script-src` keeps Tauri's hashes.
  - `worker-src` allows `blob:` because Monaco wraps each worker in a `blob:` module worker that imports the real one from `/assets`.
  - `img-src` and `media-src` allow the `ngymedia` scheme (`ngymedia:` on macOS and Linux, `http://ngymedia.localhost` on Windows), which serves the media viewer's files (see IPC contract).
  - The policy is only enforced in a built app: on desktop, `tauri dev` loads the page straight from the Vite dev server, which sends no policy (Tauri's `devCsp` only applies to mobile dev, so it is not set). Check a change to the policy, or anything newly loaded (an image host, a CDN, a worker), in a `tauri build` app. A violation shows in the webview console as a `Content-Security-Policy` error.
  - Monaco's base editor worker already fails to start and runs on the main thread instead (no `MonacoEnvironment.getWorker` is set, and the module Vite inlines for it cannot resolve its imports). Under the policy this also logs a violation for a `data:` import; that one is expected until the worker is set up.

## Backend

- Written in Rust, exposed to the frontend as Tauri commands.
- Owns all system access: filesystem, git operations, process spawning.
- Long-running work runs off the main thread and reports progress to the frontend through events.
- Errors are returned as typed, serializable values so the frontend can render them.

## Conventions

- Frontend and backend communicate only through the Tauri IPC boundary. Keep command names and payload types in sync on both sides.
- Add new UI with shadcn/ui components before writing custom ones.
- Specs for features live in `docs/spec/`; this file covers cross-cutting system knowledge only.

## IPC contract

All commands return `Result<T, NgyError>`. A failure reaches the frontend as `{ kind, message }` with `kind` one of `not_found`, `already_exists`, `invalid_input`, `outside_root`, `unsupported`, `io`, `git`, `session`, `conflict`.

Every filesystem and git command takes the repo `root` and refuses paths that resolve outside it (`..` and symlinks included). A file opened from outside the repo (dropped in from Finder) is read and saved with its own folder as the `root`, so the confinement still holds: the command can reach that folder and nothing else. `paths_missing` and `files_among` take no `root` and only say whether a path exists or is a file.

| Command | Args | Returns |
|---|---|---|
| `list_encodings` | none | `{ name, label }[]` |
| `list_dir` | `root, dir` | `{ name, path, is_dir, is_symlink, ignored, system }[]`, folders first, `.git` hidden. `ignored` (false for system files, which are not asked about): git ignores the entry (`git check-ignore`; a tracked file never is, and what is inside an ignored folder is); false outside a repo or when git cannot say. `system`: an OS metadata file (`.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`, ...) |
| `read_file` | `root, path, encoding?` | `FileContent`: `text` (with `size` and `modified`), `binary` or `too_large` |
| `file_stamp` | `root, path` | `{ size, modified }` (`modified` in ms since the epoch), or `null` when the file is gone |
| `write_file` | `root, path, text, encoding, bom, expected?` | the new `{ size, modified }`. Fails instead of replacing unmappable characters. With `expected`, fails with `conflict` when the file no longer has that stamp |
| `create_entry` | `root, parent, name, kind` (`file` or `dir`) | new path. `name` may contain `/`. Never overwrites |
| `rename_entry` | `root, path, new_name` | new path. Same folder, one name (no `/`). Never overwrites; a case-only change is allowed. Refuses the repo root and `.git`. A symlink is renamed itself |
| `copy_entry` | `root, path, dest_dir` | new path. Copies a file or folder (everything inside) into `dest_dir`, which may be the folder it is already in. Keeps the name, or uses `name copy`, `name copy 2`, ... (before the extension; a folder has none) when that is taken. Never overwrites. Refuses the repo root, `.git`, a folder into itself and anything into `.git`. A `.git` folder inside a copied folder is left out; symlinks are copied as links; a half-made copy is removed when it fails |
| `delete_entry` | `root, path` | nothing. Moves the entry to the system Trash (macOS; elsewhere `unsupported`). Never deletes for good. Refuses the repo root and `.git` |
| `git_status` | `root` | `{ is_repo, branch, detached, upstream, ahead, behind, entries[], staged_elsewhere }`; `staged_elsewhere` counts staged changes outside `root` when it is a folder inside a repo; an entry is `{ path, kind, staged, index, worktree, original }`: `index` and `worktree` are the staged and unstaged sides (`null` when none), `original` the path before a staged rename |
| `git_branches` | `root` | `{ name, current, upstream, ahead, behind, gone, committed, subject }[]`: local branches, newest commit first (`committed` in seconds since the epoch). Empty outside a repo |
| `github_pulls` | `root` | `{ state: "ready", items } or { state: "unavailable", reason, message }`: the 30 latest open pull requests `{ number, title, author, draft, branch, review, updated_at, url }`, read with `gh pr list`. `reason` is `no_gh` (not installed), `not_signed_in`, `no_remote` (no GitHub remote) or `failed` (`message` is `gh`'s own). Never an error for those: an unavailable list is an answer. Stopped after 25 seconds |
| `github_issues` | `root` | like `github_pulls`, with items `{ number, title, author, labels: { name, color }[], updated_at, url }`, read with `gh issue list` |
| `git_stage` | `root, paths` | nothing. Stages the files (relative to `root`) as they are, deletions included; paths with no change any more are skipped |
| `git_unstage` | `root, paths` | nothing. Takes the files out of the index, keeping them, a staged rename with its old path; before the first commit, out of the index altogether |
| `git_commit` | `root, message` | the new commit's short hash. The message goes in as is (stdin); hooks run, and a failure carries git's message as `git`. Stopped after 5 minutes |
| `git_head_file` | `root, path, encoding?` | `FileContent` of the file at `HEAD`, or `null` |
| `session_spawn` | `cwd, cols, rows, agent?` | session id (login shell in a PTY). `agent` is `claude`, `codex` or `agy`: the shell runs it first |
| `session_write` | `id, data` | nothing |
| `session_resize` | `id, cols, rows` | nothing |
| `session_kill` | `id` | nothing |
| `chat_links` | none | `{ session, chat, tasks }[]`: the Claude Code chat running in each session, and the commands it has running: `tasks` is `{ pid, command, elapsedSecs }[]`, oldest first, at most 20. Read from `ps` alone (see the right sidebar in `docs/spec/workspace.md`); empty when none are running or they cannot be read |
| `paths_missing` | `paths` | the entries of `paths` (at most 64) that are absolute and do not exist. Says nothing else about a path. For the sidebar to mark a deleted script |
| `files_among` | `paths` | the entries of `paths` (at most 64) that are absolute and are files; a symlink to a file comes back as the file it points at. Says nothing else about a path. For files dropped on the window, which may be folders and live anywhere |
| `chat_list` | `root` | past chats of the repo, its subfolders and its worktrees, newest first |
| `chat_read` | `cwd, id, known_size?` | `{ size, title, from, entries }`, or `null` when it is still `known_size` bytes long. Given a `size` it sent before, `entries` holds only what was added and `from` says how many entries came before; `from` is 0 for the whole conversation. Only appended lines are parsed |
| `chat_agents` | `cwd, id` | the subagents chat `id` started: `{ id, agentType, description, toolUseId?, state, depth, parentId?, startedAt?, updatedAt }[]`, in start order with each agent followed by the ones it started; one with no transcript yet comes last |
| `chat_read_agent` | `cwd, id, agent, known_size?` | the subagent's transcript, like `chat_read` |
| `log_write` | `level, message` | nothing. Writes a line from the webview to the app log |

Events: `session-output` `{ id, data }` (`data` is base64 of raw bytes) and `session-exit` `{ id, code }`.

Media files do not go through `invoke`: the webview loads them by URL from the `ngymedia` scheme (`apps/src-tauri/src/media.rs` over `ngytree_core::media`), so `<img>`, `<video>` and `<audio>` can stream them. The URL is `convertFileSrc(path, "ngymedia")` plus `?root=<repo root>`; the viewer adds `&v=<stamp>` so a file changed on disk loads again. It answers `GET` and `HEAD` only, and only for media extensions inside `root` (the same confinement as the commands): anything else is `415`, outside the root `403`, missing `404`. A `Range` header gets `206` with at most 1 MB (a player asks again for the rest) or `416`; without one the whole file is sent, up to 256 MB. Responses carry `X-Content-Type-Options: nosniff` and a CSP that blocks scripts, so an SVG opened as a page cannot run any. No CORS header: page scripts cannot read the bytes.

When the page loads or reloads, the backend ends every session: a reloaded page no longer knows them, so nothing could show their output or close them.

Text encoding: `encoding_rs` decodes and encodes. Detection order is BOM, valid UTF-8, then `chardetng`. A file with invalid bytes for its encoding is reported `lossy` and must be opened read-only.
