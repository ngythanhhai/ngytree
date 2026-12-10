import { describe, expect, it } from "vitest";
import { otherRepoAround } from "@/features/file-explorer/lib/open-repos";

const repos = [
  { name: "work", path: "/work" },
  { name: "sub", path: "/work/sub" },
];

describe("otherRepoAround", () => {
  it("names a different open repo that holds the path", () => {
    expect(otherRepoAround("/work/sub/src", repos, "/work")).toBe("sub");
    expect(otherRepoAround("/work/sub", repos, "/work")).toBe("sub");
  });

  it("ignores the repo whose tree it is, and look-alike folders", () => {
    expect(otherRepoAround("/work/notes", repos, "/work")).toBeNull();
    expect(otherRepoAround("/work/sub2/a", repos, "/work")).toBeNull();
  });

  it("sees a path that left the repo for its parent repo", () => {
    expect(otherRepoAround("/work/a.ts", repos, "/work/sub")).toBe("work");
  });
});
