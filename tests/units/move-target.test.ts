import { describe, expect, it } from "vitest";
import { destinationFor } from "@/features/file-explorer/lib/move-target";

const file = (path: string) => ({ path, isDir: false });
const dir = (path: string) => ({ path, isDir: true });

describe("destinationFor", () => {
  it("moves into the folder under the pointer", () => {
    expect(destinationFor(file("/r/a.ts"), dir("/r/lib"), "/r")).toBe("/r/lib");
  });

  it("means the file's own folder when the pointer is over a file", () => {
    expect(destinationFor(file("/r/a.ts"), file("/r/lib/b.ts"), "/r")).toBe("/r/lib");
  });

  it("means the repo root over the empty part of the tree", () => {
    expect(destinationFor(file("/r/lib/a.ts"), null, "/r")).toBe("/r");
  });

  it("does not move into the folder an entry is already in", () => {
    expect(destinationFor(file("/r/lib/a.ts"), dir("/r/lib"), "/r")).toBeNull();
    expect(destinationFor(file("/r/lib/a.ts"), file("/r/lib/b.ts"), "/r")).toBeNull();
    expect(destinationFor(file("/r/a.ts"), null, "/r")).toBeNull();
  });

  it("does not move a folder into itself or below itself", () => {
    expect(destinationFor(dir("/r/lib"), dir("/r/lib"), "/r")).toBeNull();
    expect(destinationFor(dir("/r/lib"), dir("/r/lib/deep"), "/r")).toBeNull();
    expect(destinationFor(dir("/r/lib"), file("/r/lib/deep/x.ts"), "/r")).toBeNull();
  });

  it("tells a folder from a look-alike sibling", () => {
    expect(destinationFor(dir("/r/lib"), dir("/r/lib2"), "/r")).toBe("/r/lib2");
  });
});
