import { describe, expect, it } from "vitest";
import { basename, dirname, extension, joinPath, relativeTo } from "@/shared/lib/path";

describe("path helpers", () => {
  it("basename takes the last segment with either separator", () => {
    expect(basename("/a/b/c.txt")).toBe("c.txt");
    expect(basename("C:\\a\\b")).toBe("b");
    expect(basename("/a/b/")).toBe("b");
  });

  it("dirname is empty for a bare name and / for a file at the root", () => {
    expect(dirname("/a/b/c.txt")).toBe("/a/b");
    expect(dirname("src/a.ts")).toBe("src");
    expect(dirname("README.md")).toBe("");
    expect(dirname("/README.md")).toBe("/");
  });

  it("joinPath keeps one separator and converts the relative part", () => {
    expect(joinPath("/repo", "src/a.ts")).toBe("/repo/src/a.ts");
    expect(joinPath("/repo/", "/src/a.ts")).toBe("/repo/src/a.ts");
    expect(joinPath("C:\\repo", "src/a.ts")).toBe("C:\\repo\\src\\a.ts");
  });

  it("relativeTo strips the root, and leaves paths outside it alone", () => {
    expect(relativeTo("/repo", "/repo/src/a.ts")).toBe("src/a.ts");
    expect(relativeTo("/repo/", "/repo/a.ts")).toBe("a.ts");
    expect(relativeTo("/repo", "/other/a.ts")).toBe("/other/a.ts");
    expect(relativeTo("/repo", "/repo-two/a.ts")).toBe("/repo-two/a.ts");
  });

  it("extension is lowercase and ignores dotfiles", () => {
    expect(extension("Main.TSX")).toBe("tsx");
    expect(extension(".gitignore")).toBe("");
    expect(extension("Makefile")).toBe("");
  });
});
