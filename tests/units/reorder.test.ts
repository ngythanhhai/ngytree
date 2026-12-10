import { describe, expect, it } from "vitest";
import { createDragTracker, dropSpotAt, moveItem } from "@/shared/lib/reorder";
import { useSelection } from "@/entities/file/model/selection";
import { useSessions, type Session } from "@/entities/session/model/store";

describe("moveItem", () => {
  it("moves an item before or after another", () => {
    expect(moveItem(["a", "b", "c", "d"], "a", "c", false)).toEqual(["b", "a", "c", "d"]);
    expect(moveItem(["a", "b", "c", "d"], "a", "c", true)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], "d", "a", false)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(["a", "b", "c", "d"], "b", "d", true)).toEqual(["a", "c", "d", "b"]);
  });

  it("leaves the list alone for a missing item or a move onto itself", () => {
    expect(moveItem(["a", "b"], "x", "a", false)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], "a", "x", false)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], "a", "a", true)).toEqual(["a", "b"]);
  });
});

describe("dropSpotAt", () => {
  const items = [
    { key: "a", left: 0, width: 100 },
    { key: "b", left: 104, width: 60 },
  ];
  it("lands before the first item whose middle is right of the pointer, else after the last", () => {
    expect(dropSpotAt(items, 10)).toEqual({ target: "a", after: false });
    expect(dropSpotAt(items, 60)).toEqual({ target: "b", after: false });
    expect(dropSpotAt(items, 140)).toEqual({ target: "b", after: true });
    expect(dropSpotAt([], 10)).toBeNull();
  });
});

describe("store moves", () => {
  it("reorders a repo's open files and keeps the one shown", () => {
    useSelection.setState({ byRoot: {} });
    const { open, move } = useSelection.getState();
    open("/r", "/r/a");
    open("/r", "/r/b");
    open("/r", "/r/c");
    move("/r", "/r/c", "/r/a", false);
    expect(useSelection.getState().byRoot["/r"]).toMatchObject({ open: ["/r/c", "/r/a", "/r/b"], path: "/r/c" });
  });

  it("reorders sessions within a repo but never across repos", () => {
    const s = (id: number, repoId: string): Session => ({
      id,
      repoId,
      seq: id,
      kind: "shell",
      title: null,
      status: "running",
      exitCode: null,
      unread: false,
    });
    useSessions.setState({ sessions: [s(1, "x"), s(2, "x"), s(3, "y")], activeByRepo: {} });
    useSessions.getState().move(1, 2, true);
    expect(useSessions.getState().sessions.map((x) => x.id)).toEqual([2, 1, 3]);
    useSessions.getState().move(3, 2, false);
    expect(useSessions.getState().sessions.map((x) => x.id)).toEqual([2, 1, 3]);
  });
});

describe("createDragTracker", () => {
  it("keeps a short press a click, and turns a longer one into a drag", () => {
    const t = createDragTracker();
    t.down("a", 100);
    expect(t.move(103, true)).toBeNull();
    expect(t.up()).toBeNull();
    t.down("a", 100);
    expect(t.move(110, true)).toBe("a");
    expect(t.move(102, true)).toBe("a");
    expect(t.up()).toBe("a");
  });

  it("forgets a press whose release it never saw, so a later hover does not drag", () => {
    const t = createDragTracker();
    t.down("a", 100);
    // The button went up outside the row; the next move has no button held.
    expect(t.move(300, false)).toBeNull();
    expect(t.move(320, true)).toBeNull();
    expect(t.up()).toBeNull();
  });

  it("cancels a drag", () => {
    const t = createDragTracker();
    t.down("a", 100);
    expect(t.move(150, true)).toBe("a");
    t.cancel();
    expect(t.up()).toBeNull();
  });
});
