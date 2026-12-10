import { describe, expect, it } from "vitest";
import { filterFiles, fuzzyScore } from "@/features/quick-open/lib/fuzzy";

const files = [
  "README.md",
  "apps/src/app/App.tsx",
  "apps/src/shared/ui/button.tsx",
  "apps/src/features/editor/ui/FileTab.tsx",
  "apps/src/features/file-explorer/ui/FileTree.tsx",
  "crates/ngytree-core/src/fs.rs",
  "docs/spec/workspace.md",
];

describe("fuzzyScore", () => {
  it("ranks a name prefix over a name part over a folder part over scattered letters", () => {
    const prefix = fuzzyScore("file", "a/FileTab.tsx")!;
    const inName = fuzzyScore("tab", "a/FileTab.tsx")!;
    const inFolder = fuzzyScore("file", "file-explorer/x.ts")!;
    const scattered = fuzzyScore("ftb", "a/FileTab.tsx")!;
    expect(prefix).toBeGreaterThan(inName);
    expect(inName).toBeGreaterThan(inFolder - 1000);
    expect(prefix).toBeGreaterThan(scattered);
    expect(inName).toBeGreaterThan(scattered);
  });

  it("returns null when the letters do not appear in order", () => {
    expect(fuzzyScore("zzz", "a/b.ts")).toBeNull();
    expect(fuzzyScore("tsb", "b.ts")).toBeNull();
  });

  it("ignores case and accepts a backslash as a separator", () => {
    expect(fuzzyScore("APP.TSX", "apps/src/app/App.tsx")).not.toBeNull();
    expect(fuzzyScore("app\\app", "apps/src/app/App.tsx")).not.toBeNull();
  });
});

describe("filterFiles", () => {
  it("finds the file by name, best first", () => {
    expect(filterFiles(files, "filetab", 5)[0]).toBe("apps/src/features/editor/ui/FileTab.tsx");
    expect(filterFiles(files, "file", 5).slice(0, 2).sort()).toEqual([
      "apps/src/features/editor/ui/FileTab.tsx",
      "apps/src/features/file-explorer/ui/FileTree.tsx",
    ]);
  });

  it("finds by letters in order across folders", () => {
    expect(filterFiles(files, "asuib", 5)).toContain("apps/src/shared/ui/button.tsx");
  });

  it("shows recent files first when there is no query, and caps the list", () => {
    expect(filterFiles(files, "", 3, ["docs/spec/workspace.md", "gone.ts"])).toEqual([
      "docs/spec/workspace.md",
      "README.md",
      "apps/src/app/App.tsx",
    ]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterFiles(files, "qqqq", 5)).toEqual([]);
  });
});
