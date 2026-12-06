---
name: cross-review
description: Ask a different AI (Codex, Antigravity, or Claude) to review the current changes for a second opinion, then verify each finding before fixing it. Use before marking a PR ready, and before committing large changes.
---

# Cross-review

1. Pick a reviewer AI different from the one that wrote the code.
2. Send the request in read-only mode. Scope and checklist live in `.claude/agents/reviewer.md`, shared by every AI. Example with agy:

```bash
agy --mode plan -p "Review the uncommitted changes in this repo \
following the instructions in .claude/agents/reviewer.md."
```

   For Codex, replace `agy --mode plan -p` with `codex exec --sandbox read-only`. For Claude, replace it with `claude --permission-mode plan -p`. To review a whole branch, change "the uncommitted changes" to "the current branch compared to develop". If the branch is part of a branch chain, compare against the branch before it.

3. Verify each finding: read the code, write a test that reproduces it when possible. Mark each finding as valid, invalid, or unsure.
4. Fix only the findings confirmed as valid.
5. Report back: the list of findings, the verdict on each, and what was fixed.
   - With a PR: write the full report in the PR (description or comment). To the user, give only a short summary with the PR link (rule in the "Git and PR" section of `AGENTS.md`).
   - Without a PR (uncommitted changes, or a branch with no PR yet): give the full report to the user.
