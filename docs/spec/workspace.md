# Workspace (MVP)

A window holds several repos. Each repo has its own file tree and its own terminal sessions.

```
┌──────────────────────────────────────────────────────────┐
│ [ngytree] [ngytype] [api]  +                    repo bar │
├───────────┬──────────────────────────────┬───────────────┤
│ Files     │ [Terminal] [File]            │ Sessions   +  │
│ Changes   │                              │ ● claude    ⌄ │
│ ▾ src     │   terminal, or editor / diff │ │● Fix login… │
│   a.ts  M │                              │ │○ Found it…  │
│           │                              │ │▪ Bash git s │
│           │                              │ ○ pnpm dev    │
│           │                              │ ▸ History     │
├───────────┴──────────────────────────────┴───────────────┤
│ repo · branch ↑1 ↓0 · 3 changes · 2 sessions   UTF-8 Ln 4│
└──────────────────────────────────────────────────────────┘
```

- **Repo bar**: one tab per opened folder; `+` opens a folder picker. The list is remembered. A tab whose sessions have output you have not seen (and that is not the open one) shows a halo around its colored dot and a brighter name. Closing a repo ends its sessions and closes its file tabs; it asks first when sessions run or files have unsaved edits, and names those files.
- **Get started**: with no repo open, the window shows the Get Started screen instead of the repo view: an **Open folder** button (`⌘O`), the folders opened before ("Recent", newest first, at most 8, kept in `localStorage` under `ngytree.repos` with the open tabs), and the main shortcuts. Each recent folder has the colour its tab would have; clicking one opens it, and `×` on hover takes it off the list. A recent folder that is gone from disk is struck through, says "Folder not found" and cannot be opened (`paths_missing`). A folder joins the list when it is opened, and stays when its tab is closed.
- **Left sidebar**: `Files` is the folder tree (lazy, right-click to create a file or folder). Entries git ignores, and files the system writes on its own (`.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`), are shown faded; a tracked file is never faded for being ignored, everything inside an ignored folder is, and a system file is faded wherever it is (even when tracked). They stay in the tree and open like any other. `Changes` lists files git reports as changed, staged and not, with a box to commit (see `git/source-control.md`). `Search` finds text in the repo's files with `git grep` (so ignored and binary files are skipped, untracked ones are included): a box with Match case, Match whole word and Use regular expression switches; it searches a moment after typing stops, or on Enter. Hits are grouped by file with the match highlighted; clicking one opens the file with the cursor on that line. Up to 1000 hits are shown. It needs a git repository.
  - Click an entry to pick it (it is highlighted; an open file's entry is picked when it opens). `⌘C` copies the picked file or folder and `⌘V` pastes it into the picked folder, or beside the picked file; with the copied entry itself picked, the copy lands beside it as `name copy`, `name copy 2` (the extension stays last: `a copy.txt`), so click a file, `⌘C`, `⌘V` duplicates it. Right-click offers Copy, Paste and Duplicate (Duplicate is copy and paste in one step, beside the entry; Paste goes into the clicked folder, or beside the clicked file, or the repo root on the empty part). A folder is copied with everything in it, except `.git` folders; it never overwrites, and a folder cannot be pasted into itself. Copying works within one repo and takes the file as saved on disk, not unsaved edits. The pasted entry is picked, so `⌘V` again makes `name copy 2`. Opening a file moves the keyboard into the editor, so `⌘C` and `⌘V` stay with the tree until something is clicked or typed in the editor; after that they are the editor's own. A text field (rename box, search box) always keeps them, and with nothing copied in the tree `⌘V` pastes text as usual.
  - Right-click an entry to rename it in place (Enter confirms, Escape cancels; a file's name is selected without its extension) or move it to the Trash after a confirmation. Renaming never overwrites an existing entry; changing only the case of a name works. Open files follow a rename, unsaved edits included, and close with a delete; the confirmation names files whose unsaved edits would be lost. Drag an entry onto a folder to move it there (a file under the pointer means the folder it sits in; the empty part of the tree is the repo root; a closed folder opens after a short hover; Escape cancels). It never overwrites, and a folder cannot go into itself, into `.git`, or into another repo open in NgyTree. Open files follow the move, and `⌘Z` takes back the latest moves (up to 50 per repo) while no text field, editor or terminal has the keys. Drag an entry onto a terminal to type its absolute path there. Moving to the Trash works on macOS; elsewhere it fails with a message and nothing is deleted. A folder that is, or holds, another repo open in NgyTree cannot be renamed or deleted from the tree, and neither can `.git` in any case. Renaming onto a file that is gone on disk but still open with unsaved edits is refused, so those edits are not dropped.
- **Center**: tabs in two rows above one view.
  - Terminal row, always there: one tab per session of the repo. Each repo starts with a terminal in its root folder. `+` opens a menu: Terminal, Claude Code, Codex, Antigravity. An agent starts inside a login shell in the repo root (`claude`, `codex`, `agy`), and the shell takes over when the agent quits, so the tab stays.
  - File row, only while a file is open: one tab per open file, in the order opened. Opening a file that is already open shows its tab. A file with unsaved edits shows a dot; closing it asks first.
  - Drag a tab sideways to move it within its row; a bar in the repo colour marks where it lands, and near an end the row scrolls. Escape cancels a drag. With a tab focused, `⌥⇧←` / `⌥⇧→` move it one place. Terminal order also sets the order in the sessions sidebar.
  - **Split**: the button after `+` in the terminal row, `⌘\`, or right-click a terminal tab splits the view in two side by side: a new terminal, or the tab picked, opens on the right with the focus and the terminal shown moves left. Clicking a tab shows it in the focused pane; the other pane's tab has a faint repo-coloured outline, and picking it (or clicking inside that pane) moves the focus there. The focused pane has a repo-coloured line on top. Drag the divider (or focus it and use `←` / `→`) to resize, from 20% to 80%; double-click it for half and half. The width is kept per repo for the next split. The same button or `⌘\` goes back to one pane, and so does closing either pane's terminal. Split is per repo, at most two panes, and hidden while a file is shown.
  - Drag files or folders from Finder onto a terminal to type their paths into it, like Terminal.app: each path is shell-quoted when it needs it (single quotes), paths are separated by spaces, and a space follows the last so the next word can be typed. It goes in as a paste, so an agent that asks for bracketed paste gets it as one block. In a split the terminal under the pointer takes it, and gets a repo-coloured outline while files are over it. A drop anywhere else does nothing.
  - A link in a terminal (`http`, `https`) is underlined when the pointer is over it. `⌘`-click (`Ctrl`-click elsewhere) opens a small menu under the pointer with the link on top and two choices: **Open in browser** and **Copy link** (a toast says it was copied). Escape, a click elsewhere, scrolling or resizing closes it; the arrow keys move between the two choices, and the terminal gets the keyboard back. A plain click on a link does nothing, so selecting text or focusing the terminal does not open anything.
  - Terminals are drawn with WebGL (xterm's own renderer builds a DOM element per cell, which scrolls slowly under agent output), falling back to the DOM renderer where WebGL is missing or its context is lost. The wheel scrolls twice xterm's default step. The scrollbar is thin and rounded like the app's other scrollbars.
  - Each tab has `×` (also middle click). Closing the shown file shows the tab to its right, else to its left. With no file open, the view goes back to the terminal.
  - The view shows the current tab of the row used last; that tab is a box in the repo colour. The current tab of the other row is a grey box.
- **Right sidebar**: terminal sessions of the current repo. A session starts in the repo folder. A dot marks output the user has not seen.
  - When Claude Code runs in a session, clicking the session (or its chevron) opens the chat as a timeline below it; clicking the selected session again closes it. The timeline shows one short line per prompt (filled dot), reply (hollow dot), tool call or `!` shell command (square). The latest 30 show first; "Show earlier" adds more. Commands have a copy button.
  - Subagents the chat started (Claude Code's `Agent` tool) are listed under the session row, whether or not its chat is open, each agent a subagent started right under it, indented by how deep they were spawned. Each line shows the agent's task, its type and how long it ran or has been running. A running agent has a turning half ring, one with no new message for 15 minutes a dashed ring, a finished one a hollow dot. Finished agents fold into one "n finished agents" line that opens the list. Clicking an agent opens its own chat as a timeline below it. In the parent's timeline, the `Agent` call of a busy agent carries the same turning ring; it stops once the agent goes quiet, which is also how an agent cut off by a crash looks.
  - Commands Claude Code has running (a script it started in the background, such as `python s.py`, or one it is waiting on) are listed under the session row, below the subagents, each with a turning half ring, the command line (every absolute path in it cut to its last part, so `Python s.py`; the full line is the tooltip) and how long it has run, to the second (`7s`, `2m 05s`, `1h 02m 05s`). When one ends, it stays below the running ones as a hollow dot with how long it ran; the list sees a process end, not how it ended, so it never says it succeeded. Only commands that ran 5 seconds or more are kept, the last 5 per session, until the session's chat goes away (or another chat starts in it) or the app reloads. The end is placed halfway between the poll that saw it running and the one that did not (every 3 s), so a time can be off by about 1.5 s; a command shorter than a poll may not be seen at all. When the window was hidden for a while, a command that ended meanwhile counts only up to when it was last seen running. When the command names its script with an absolute path (`python3 /w/s.py`, `/w/run.sh`), a button on the row copies that path, and once the script is deleted the row says "deleted" and is struck through (`paths_missing`, checked on each poll). The script is the first argument of an interpreter (`python3`, `node`, `bash`, ...) that is not a flag, looking through `env`; inline code (`bash -c`, `python3 -m`) has none, and a flag's own value can pass for the script (`node --require /a/x.js /a/s.js`). A script named by a relative path (`python3 s.py`) has no known path, so no button and no deleted mark; a path with a space in it is cut at the space, because `ps` shows no quotes. Nothing is shown when there are no commands. They come from the process list (`ps`), not from Claude Code's files, so a new Claude Code version does not break them: the commands are what runs below the shells Claude Code starts for each command (it wraps even a lone command in one). What Claude Code starts directly, with no shell (MCP servers, plugins, `caffeinate`), is not a command it ran and is not listed. A process that detaches from its parent (`nohup`, `setsid`, a daemon) is not seen. When a shell has nothing below it, so what it runs cannot be read, nothing is shown for it and the log gets one line: "A background process is running under Claude Code, but what it runs could not be read." Not on Windows. Codex and Antigravity are not read yet.
  - Clicking a line opens it in full in a dialog: Markdown rendered, every code block and command with a copy button, `←` / `→` to step through the chat.
  - **History**, collapsed at the bottom, lists earlier Claude Code chats of the repo (newest first, up to 50): those started in the repo folder, in a subfolder, or in another git worktree of the repo. A chat outside the repo root is labelled with its subfolder, or a branch icon and the worktree's folder name. Each opens the same timeline. Chats running in a session are not repeated there.
  - Tool lines show file paths relative to the folder the chat ran in, or under `~`.
  - History, and every timeline, slides open and closed. While a chat loads, placeholder lines pulse on the rail; then its lines fade in one after another, and the timeline's height follows its content smoothly as messages arrive. No motion when the system asks for reduced motion.
  - The chat comes from Claude Code's own files: `~/.claude/sessions/<pid>.json` links a process to its chat, `~/.claude/projects/<folder>/<id>.jsonl` holds the transcript (`$CLAUDE_CONFIG_DIR` replaces `~/.claude`). Subagents live next to the transcript: `<id>/subagents/agent-<agent id>.meta.json` (type, task, the starting tool call, the agent that started it, `finished` once done) and `agent-<agent id>.jsonl` (its chat). The format is internal to Claude Code: a transcript NgyTree cannot understand is hidden, never shown half-broken, and the reason goes to the log. Codex and Antigravity are not read yet.
- **File tab**:
  - A file git reports as changed opens as a diff (HEAD on the left, working copy on the right, editable). Any other file opens as a plain editor.
  - Monaco provides find and replace with regex, case and whole-word toggles (`Cmd+F`, `Cmd+Option+F`).
  - The encoding picker reopens the file with another encoding. The chosen encoding is used when saving (`Cmd+S`).
  - **Images, video and audio** open in a viewer instead of the editor, read straight from disk. Formats: images `png`, `jpg`/`jpeg`, `gif`, `webp`, `avif`, `svg`, `bmp`, `ico`; video `mp4`, `m4v`, `mov`, `webm`; audio `mp3`, `m4a`, `aac`, `wav`, `flac`, `ogg`/`oga`/`opus`. Whether a file plays depends on the system webview's codecs (WKWebView on macOS); one it cannot decode shows a message with Reveal in Finder. Older or rarer formats (`avi`, `mkv`, `tiff`, `heic`, ...) are not opened as media.
    - Image: fitted to the view (a small bitmap stays at its size; an SVG is enlarged to fill it), on a checkerboard so transparent parts show; a button switches it between light and dark (remembered). The header shows width × height, file size and the zoom: `−` / `+`, Fit, 100%. Keys with the image focused: `+` `-` `0` (fit) `1` (100%). `⌘`/`Ctrl` + wheel or a pinch zooms around the pointer, double-click switches between fit and 100%, and dragging pans a zoomed image. From 200% a bitmap's pixels show as squares.
    - Video and audio: the webview's own player, with size, length and file size in the header. A video loads in ranges of at most 1 MB, so seeking a long one does not read it whole. Playback pauses when the File tab is hidden.
    - An SVG opens as an image, with Preview / Diff (when changed) / Editor to edit it as text. With unsaved edits, the preview shows the saved file and says so. Other media has no diff view.
    - Like text files, the file is checked every 3 seconds and when the window regains focus; a change on disk (an agent writing a new screenshot) loads it again.
- **Footer**: repo, branch, ahead/behind, change count, session count, and for the open file its encoding, line ending and cursor position.

## Shortcuts

| Keys (macOS) | Action |
|---|---|
| `⌘T` | New terminal in the current repo (other kinds from the `+` menu) |
| `⌘O` | Open a folder as a repo |
| `⌘P` | Go to file: a box to type part of a file name (or letters of its path in order) and open the best match; with no query the open files come first. Arrow keys pick, Enter opens, Esc closes |
| `⇧⌘F` | Search in files: shows the left sidebar's Search view with the box focused |
| `⌘1` / `⌘2` | Show the current terminal / the current file |
| `⌘W` | Close the file tab on screen (terminal tabs close with `×` only, so an agent is never closed by accident) |
| `⌘B` / `⇧⌘B` | Show or hide the files sidebar / the sessions sidebar |
| `⌘\` | Split the terminal view with a new terminal, or back to one pane |
| `⌘,` | Settings |
| `⌘⇧[` / `⌘⇧]` | Previous / next repo |
| `⌘S` | Save (in the editor) |
| `⌘C` / `⌘V` | In the file tree: copy the picked file or folder / paste it (duplicates it when pasted beside itself) |
| `⌘F` / `⌥⌘F` | Find / find and replace (Monaco, regex supported) |
| `⌘` click a link | In a terminal: open or copy the link |
| `⇧↩` / `⌥↩` | New line in the terminal without submitting (sends ESC + CR, which Claude Code reads as a line break) |

On other systems the app shortcuts use `Ctrl+Shift` instead of `⌘`, so `Ctrl` keys still reach the shell.

## Notes

- The app writes a log to `~/Library/Logs/dev.ngyth.ngytree/ngytree.log` on macOS (the platform's app log folder elsewhere). At 2 MB it moves to `ngytree.1.log`. It records unreadable chats, UI areas that crashed and were hidden, and panics.

- Unsaved edits live in an editor model per file, so switching files or tabs keeps them. Closing the app does not.
- A file is opened read-only when its bytes are not valid in the chosen encoding, so a save can never write replacement characters.
- Changes made on disk, by an agent or another app, reach open files: every open file is checked when the window regains focus, the file on screen when its tab shows and every 3 seconds. A check compares size and modification time and reads the file only when they differ. A file without unsaved edits is re-read. A file with unsaved edits keeps them and shows a bar: "Discard mine and reload", or "Keep mine", after which the next save overwrites the disk copy.
- Saving refuses to overwrite a file that changed on disk since it was read, and shows the same bar.

Out of scope for the MVP: git worktree management, file watching (git status refreshes every few seconds and on window focus).

## Settings and sidebars

- The top bar's right end has, left to right: toggle the files sidebar, toggle the sessions sidebar, Settings.
- A hidden sidebar keeps its state (open folders, expanded chats) but runs nothing: React `Activity` stops its effects, so file tree refresh on focus, chat history and transcript polling, and chat link polling pause until it shows again. On showing, the file tree reloads its open folders. Git status keeps polling, since the status bar, the editor's diff mode and file tabs use it.
- Settings (applied as changed, saved in `localStorage` under `ngytree.appearance`):
  - Menu labels: tab-like menus (Files / Changes / Search in the left sidebar, Preview / Diff / Editor in the File tab) show their name, or only an icon (the name stays as the tooltip).
  - Background: a preset palette (Graphite, Midnight, Black, Ember, Forest, Slate). It sets the surface colours of the UI, terminals and editor; ANSI and git colours stay.
  - Interface text: font and size (11–16 px). Text and spacing are in `rem`, so the size scales the whole UI.
  - Code text: font and size (10–22 px) for terminals and the editor.
  - Fonts: the list shows the fonts this machine has (detected by measuring text), plus "Other font…" to type any installed font by name.

