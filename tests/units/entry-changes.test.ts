import { beforeEach, describe, expect, it } from "vitest";
import { isAtOrUnder, movedPath } from "@/entities/file/model/paths";
import { useSelection } from "@/entities/file/model/selection";

beforeEach(() => useSelection.setState({ byRoot: {} }));

describe("paths", () => {
  it("knows what lies in a folder, and not what only starts like it", () => {
    expect(isAtOrUnder("/r/src", "/r/src")).toBe(true);
    expect(isAtOrUnder("/r/src/a.ts", "/r/src")).toBe(true);
    expect(isAtOrUnder("/r/srcx/a.ts", "/r/src")).toBe(false);
    expect(movedPath("/r/src/deep/a.ts", "/r/src", "/r/lib")).toBe("/r/lib/deep/a.ts");
    expect(movedPath("/r/srcx/a.ts", "/r/src", "/r/lib")).toBe("/r/srcx/a.ts");
  });
});

describe("selection after a rename or delete on disk", () => {
  const open = (root: string, ...paths: string[]) => paths.forEach((p) => useSelection.getState().open(root, p));

  it("points the tabs of a renamed folder at the new path, in place, in every repo", () => {
    open("/r", "/r/a.ts", "/r/src/b.ts", "/r/src/c.ts");
    // The same file is open in a nested repo too.
    open("/r/src", "/r/src/c.ts");
    useSelection.getState().renamed("/r/src", "/r/lib");
    expect(useSelection.getState().byRoot["/r"]).toMatchObject({ open: ["/r/a.ts", "/r/lib/b.ts", "/r/lib/c.ts"], path: "/r/lib/c.ts" });
    expect(useSelection.getState().byRoot["/r/src"]).toMatchObject({ open: ["/r/lib/c.ts"], path: "/r/lib/c.ts" });
  });

  it("closes the tabs of a deleted folder and shows the nearest tab that stays", () => {
    open("/r", "/r/a.ts", "/r/src/b.ts", "/r/src/c.ts", "/r/d.ts");
    useSelection.getState().open("/r", "/r/src/b.ts");
    useSelection.getState().removed("/r/src");
    expect(useSelection.getState().byRoot["/r"]).toMatchObject({ open: ["/r/a.ts", "/r/d.ts"], path: "/r/d.ts" });
  });

  it("merges a tab already at the new path with the moved one", () => {
    open("/r", "/r/a.ts", "/r/b.ts");
    useSelection.getState().renamed("/r/a.ts", "/r/b.ts");
    expect(useSelection.getState().byRoot["/r"]?.open).toEqual(["/r/b.ts"]);
  });

  it("leaves the state alone when no open tab is affected", () => {
    open("/r", "/r/a.ts");
    const before = useSelection.getState().byRoot;
    useSelection.getState().renamed("/r/zzz", "/r/yyy");
    useSelection.getState().removed("/r/zzz");
    expect(useSelection.getState().byRoot).toBe(before);
  });
});
