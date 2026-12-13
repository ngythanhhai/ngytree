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
  echo "=== diff"
  git diff origin/develop...HEAD
} > "$TMPDIR/review-prompt.txt"
```

   If the branch is part of a branch chain, diff against `origin/<previous branch>` instead. For uncommitted changes, use `git diff HEAD` and also `cat` every new file listed as `??` by `git status --short -u`.

3. Run the reviewer in read-only mode. Example with agy:

```bash
agy --mode plan --sandbox \
  --settings '{"permissions":{"allow":[
    "command(git log)",
    "command(git diff)",
    "command(git show)",
    "command(cat)",
    "command(rg)",
    "command(ls)"
  ]}}' \
  -p "$(cat "$TMPDIR/review-prompt.txt")"
```

   Why the flags: `agy` in headless mode cannot ask for permission, so it auto-denies any shell command and ends with "no output produced". `--settings` takes a JSON that applies to this run only and is never saved; it allows just the read-only commands above, and everything else stays denied. `--mode plan` and `--sandbox` keep it from editing files. Write each rule as `command(<name>)`; the `command(git log:*)` form does not match. Do not use `--dangerously-skip-permissions`.

   For Codex, replace the whole `agy` command with `codex exec --sandbox read-only`. For Claude, replace it with `claude --permission-mode plan -p`.

4. Verify each finding: read the code, write a test that reproduces it when possible. Mark each finding as valid, invalid, or unsure.
5. Fix only the findings confirmed as valid. Ask the owner about unsure findings. Until the owner decides, they don't count as handled, so the PR stays draft and an inner chain PR isn't merged.
6. Report back: the list of findings, the verdict on each, and what was fixed.
   - With a PR: write the full report in the PR (description or comment). To the user, give only a short summary with the PR link (rule in the "Git and PR" section of `AGENTS.md`).
   - Without a PR (uncommitted changes, or a branch with no PR yet): give the full report to the user.
