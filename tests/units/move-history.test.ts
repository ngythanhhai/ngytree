import { describe, expect, it } from "vitest";
import { forgetMoves, lastMove, MAX_MOVES, recordMove, takeLastMove } from "@/entities/file/model/move-history";

describe("move history", () => {
  it("undoes moves latest first, per repo", () => {
    recordMove("/a", { from: "/a/x.ts", to: "/a/lib/x.ts" });
    recordMove("/a", { from: "/a/y.ts", to: "/a/lib/y.ts" });
    recordMove("/b", { from: "/b/z.ts", to: "/b/lib/z.ts" });
    expect(lastMove("/a")).toEqual({ from: "/a/y.ts", to: "/a/lib/y.ts" });
    expect(takeLastMove("/a")?.to).toBe("/a/lib/y.ts");
    expect(takeLastMove("/a")?.to).toBe("/a/lib/x.ts");
    expect(takeLastMove("/a")).toBeUndefined();
    expect(lastMove("/b")?.from).toBe("/b/z.ts");
    forgetMoves("/b");
    expect(lastMove("/b")).toBeUndefined();
  });

  it("keeps only the latest moves", () => {
    for (let i = 0; i < MAX_MOVES + 5; i++) recordMove("/c", { from: `/c/${i}`, to: `/c/d/${i}` });
    let count = 0;
    let oldest = "";
    for (let m = takeLastMove("/c"); m; m = takeLastMove("/c")) {
      count++;
      oldest = m.from;
    }
    expect(count).toBe(MAX_MOVES);
    expect(oldest).toBe("/c/5");
  });
});
