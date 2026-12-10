import { beforeEach, describe, expect, it } from "vitest";
import { nextAfterClose, useSelection } from "@/entities/file/model/selection";

const root = "/repo";
const state = () => useSelection.getState().byRoot[root];

describe("open files", () => {
  beforeEach(() => useSelection.setState({ byRoot: {} }));

  it("adds each file once, in the order opened, and shows the last one", () => {
    const { open } = useSelection.getState();
    open(root, "/repo/a.rs");
    open(root, "/repo/b.rs");
    open(root, "/repo/a.rs");
    expect(state()?.open).toEqual(["/repo/a.rs", "/repo/b.rs"]);
    expect(state()?.path).toBe("/repo/a.rs");
  });

  it("shows the right neighbour after closing the shown file, then the left one", () => {
    const { open, close } = useSelection.getState();
    for (const p of ["/repo/a", "/repo/b", "/repo/c"]) open(root, p);
    open(root, "/repo/b");
    close(root, "/repo/b");
    expect(state()?.path).toBe("/repo/c");
    close(root, "/repo/c");
    expect(state()?.path).toBe("/repo/a");
    close(root, "/repo/a");
    expect(state()?.path).toBeUndefined();
    expect(state()?.open).toEqual([]);
  });

  it("keeps the shown file when another tab closes", () => {
    const { open, close } = useSelection.getState();
    open(root, "/repo/a");
    open(root, "/repo/b");
    close(root, "/repo/a");
    expect(state()?.path).toBe("/repo/b");
  });

  it("picks no neighbour for a file that is not open", () => {
    expect(nextAfterClose(["/a"], "/b")).toBeUndefined();
  });
});
