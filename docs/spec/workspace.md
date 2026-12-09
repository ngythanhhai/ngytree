# Workspace (MVP)

A window holds several repos. Each repo has its own file tree and its own terminal sessions.

```
┌──────────────────────────────────────────────────────────┐
│ [ngytree] [ngytype] [api]  +                    repo bar │
├───────────┬──────────────────────────────┬───────────────┤
│ Files     │ [Terminal] [File]            │ Sessions   +  │
│ Changes   │                              │ ● zsh 1       │
│ ▾ src     │   terminal, or editor / diff │ ○ pnpm dev    │
│   a.ts  M │                              │               │
├───────────┴──────────────────────────────┴───────────────┤
│ repo · branch ↑1 ↓0 · 3 changes · 2 sessions   UTF-8 Ln 4│
└──────────────────────────────────────────────────────────┘
```

- **Repo bar**: one tab per opened folder; `+` opens a folder picker. The list is remembered.
- **Left sidebar**: `Files` is the folder tree (lazy, right-click to create a file or folder). `Changes` lists files git reports as changed.
- **Center**: two tabs, `Terminal` (the selected session) and `File`. Clicking a file selects the `File` tab.
- **Right sidebar**: terminal sessions of the current repo. A session starts in the repo folder. A dot marks output the user has not seen.
- **File tab**:
  - A file git reports as changed opens as a diff (HEAD on the left, working copy on the right, editable). Any other file opens as a plain editor.
  - Monaco provides find and replace with regex, case and whole-word toggles (`Cmd+F`, `Cmd+Option+F`).
  - The encoding picker reopens the file with another encoding. The chosen encoding is used when saving (`Cmd+S`).
- **Footer**: repo, branch, ahead/behind, change count, session count, and for the open file its encoding, line ending and cursor position.

Out of scope for the MVP: git worktree management, rename and delete in the tree, file watching (git status refreshes every few seconds and on window focus), terminal split panes.
