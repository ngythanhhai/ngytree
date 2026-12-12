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

  it("adds a tab in the background without changing the file on screen or its seq", () => {
    const { open, add } = useSelection.getState();
    open(root, "/repo/a");
    const seq = state()?.seq;
    add(root, "/elsewhere/b.txt");
    add(root, "/elsewhere/b.txt");
    expect(state()?.open).toEqual(["/repo/a", "/elsewhere/b.txt"]);
    expect(state()?.path).toBe("/repo/a");
    expect(state()?.seq).toBe(seq);
  });

  it("makes a background tab the current one when no file is open, still without asking to show it", () => {
    useSelection.getState().add(root, "/elsewhere/b.txt");
    expect(state()).toMatchObject({ path: "/elsewhere/b.txt", open: ["/elsewhere/b.txt"], seq: 0 });
    // A real open after that does ask: its seq is above 0.
    useSelection.getState().open(root, "/elsewhere/b.txt");
    expect(state()?.seq).toBeGreaterThan(0);
  });

  it("picks no neighbour for a file that is not open", () => {
    expect(nextAfterClose(["/a"], "/b")).toBeUndefined();
  });
});
