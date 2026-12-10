import { describe, expect, it } from "vitest";
import { groupChanges, unstagePaths } from "@/entities/repo/lib/changes";
import type { GitEntry } from "@/entities/repo/model/types";

const entry = (path: string, index: GitEntry["index"], worktree: GitEntry["worktree"], original: string | null = null): GitEntry => ({
  path,
  kind: worktree ?? index ?? "modified",
  staged: index !== null,
  index,
  worktree,
  original,
});

describe("groupChanges", () => {
  it("lists staged and unstaged sides, a file changed in both in both", () => {
    const { staged, unstaged } = groupChanges([
      entry("both.ts", "modified", "modified"),
      entry("new.ts", "added", null),
      entry("fresh.ts", null, "untracked"),
      entry("clash.ts", null, "conflicted"),
      entry("gone.ts", null, "deleted"),
    ]);
    expect(staged.map((r) => [r.entry.path, r.kind])).toEqual([
      ["both.ts", "modified"],
      ["new.ts", "added"],
    ]);
    expect(unstaged.map((r) => [r.entry.path, r.kind])).toEqual([
      ["both.ts", "modified"],
      ["fresh.ts", "untracked"],
      ["clash.ts", "conflicted"],
      ["gone.ts", "deleted"],
    ]);
  });

  it("unstages a rename together with the path it came from", () => {
    const { staged } = groupChanges([entry("src/new.ts", "renamed", null, "src/old.ts"), entry("a.ts", "modified", null)]);
    expect(unstagePaths(staged)).toEqual(["src/new.ts", "src/old.ts", "a.ts"]);
  });
});
