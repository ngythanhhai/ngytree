---
name: cross-review
description: Ask a different AI (Codex, Antigravity, or Claude) to review the current changes for a second opinion, then verify each finding before fixing it. Use before marking a PR ready, and before committing large changes.
---

# Cross-review

1. Pick a reviewer AI different from the one that wrote the code.
2. Put the diff in the prompt. A reviewer run with `-p` in plan or read-only mode may not be allowed to run git, and then it stops without reviewing. Scope and checklist live in `.claude/agents/reviewer.md`, shared by every AI.

```bash
git fetch origin
{
  echo "Review this change. Do not edit files."
  cat .claude/agents/reviewer.md
  echo "=== all files tracked by git (git ls-files)"
  git ls-files
  echo "=== diff"
  git diff origin/develop...HEAD
} > "$TMPDIR/review-$(basename "$PWD").txt"
```

   If the branch is part of a branch chain, diff against `origin/<previous branch>` instead. For uncommitted changes, use `git diff HEAD` and also `cat` every new file listed as `??` by `git status --short -u`.

3. Run the reviewer in read-only mode. Example with agy:

```bash
agy --mode plan --sandbox \
  --settings '{"permissions":{"allow":[
    "command(git log)",
    "command(git diff)",
    "command(git show)",
    "command(git status)",
    "command(git grep)",
    "command(grep)",
    "command(cat)",
    "command(ls)"
  ]}}' \
  -p "Do not run shell commands and do not read .git. To see more, read files by the paths listed below.
Answer directly, do not write a plan.
$(cat "$TMPDIR/review-$(basename "$PWD").txt")"
```

   Why the flags: with `-p`, `agy` cannot ask for permission. One denied shell command ends the whole run with "no output produced", and the **exit code is still 0**, so judge the run by its output. The allow list alone is not enough, since `agy` also tries commands outside it, such as the check script. So its prompt starts by banning shell commands and reads of `.git` (a file in a worktree, also denied), and the prompt lists the files in the repo because `agy` cannot list them without the shell. The ban is for `agy` only: Codex reads files through the shell. `--settings` allows just the commands above as a fallback. `--settings` takes a JSON that applies to this run only and is never saved. `--mode plan` makes `agy` hold back edits, and `--sandbox` restricts its terminal, but neither is a read-only guard for the workspace, and an allowed command can still write (for example `git diff --output=<file>`). So compare `git status` and `git diff --stat` before and after the review. Write each rule as `command(<name>)`; the `command(git log:*)` form does not match. `rg` is not available under `--sandbox`, so allow `grep` and `git grep` instead. Do not use `--dangerously-skip-permissions`.

   For Codex, run this instead:

```bash
codex exec --sandbox read-only "$(cat "$TMPDIR/review-$(basename "$PWD").txt")"
```

   For Claude, run this instead:

```bash
claude --permission-mode plan -p "$(cat "$TMPDIR/review-$(basename "$PWD").txt")"
```

4. Verify each finding: read the code, write a test that reproduces it when possible. Mark each finding as valid, invalid, or unsure.
5. Fix only the findings confirmed as valid. Ask the owner about unsure findings. Until the owner decides, they don't count as handled, so the PR stays draft and an inner chain PR isn't merged.
6. Report back: the list of findings, the verdict on each, and what was fixed.
   - With a PR: write the full report in the PR (description or comment). To the user, give only a short summary with the PR link (rule in the "Git and PR" section of `AGENTS.md`).
   - Without a PR (uncommitted changes, or a branch with no PR yet): give the full report to the user.
