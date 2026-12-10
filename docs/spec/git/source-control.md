# Source control

The `Changes` view of the left sidebar stages and commits. It does not discard changes, push or pull.

- **Commit box** at the top: a message field and a Commit button. `⌘↩` (`Ctrl+↩` elsewhere) in the field commits. The button says how many files go in and is disabled while nothing is staged or the message is empty. The message is kept per repo while the view is closed, and after a commit that failed; a commit clears it.
- **Staged** lists what goes into the next commit, from git's index column. **Changes** lists what does not: changes not staged yet, new (untracked) files and conflicts. A file changed in both shows in both, each with its own letter.
- Each file has `+` (stage) or `−` (unstage) on hover or focus; each group's header has the same for all of its files. Staging takes the file as it is now, deletions included. Unstaging keeps the file as it is; a staged rename is unstaged with the path it came from. Before the first commit there is no `HEAD` to go back to, so unstaging takes files out of the index.
- Clicking a file opens it, as a diff against `HEAD` like before.
- One git action runs at a time. Git's own message shows when one fails (a failing hook, a missing `user.name`, nothing staged), and the status refreshes after each.
- Paths go to git as literal pathspecs after `--`, so names such as `[x].txt` mean that file. The message goes to `git commit -F -` on stdin, never through a shell, and git never waits for an editor.
