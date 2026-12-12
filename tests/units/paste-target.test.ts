import { describe, expect, it } from "vitest";
import { pasteTarget } from "@/features/file-explorer/lib/paste-target";

const copied = (path: string) => ({ path });
const file = (path: string) => ({ path, isDir: false });
const dir = (path: string) => ({ path, isDir: true });

describe("pasteTarget", () => {
  it("goes into the picked folder", () => {
    expect(pasteTarget(copied("/r/a.ts"), dir("/r/lib"), "/r")).toBe("/r/lib");
  });

  it("goes into the folder of the picked file", () => {
    expect(pasteTarget(copied("/r/a.ts"), file("/r/lib/b.ts"), "/r")).toBe("/r/lib");
  });

  it("goes to the repo root when nothing is picked", () => {
    expect(pasteTarget(copied("/r/lib/a.ts"), null, "/r")).toBe("/r");
  });

  it("puts a copy beside the entry when it is the one picked, file or folder", () => {
    expect(pasteTarget(copied("/r/lib/a.ts"), file("/r/lib/a.ts"), "/r")).toBe("/r/lib");
    expect(pasteTarget(copied("/r/lib"), dir("/r/lib"), "/r")).toBe("/r");
  });

  it("puts the next paste beside the copy just made, so a folder is not nested in its own copy", () => {
    // Copy /r/pkg, paste: /r/pkg copy is made and picked as fresh. Pasting again goes to /r, not into it.
    expect(pasteTarget(copied("/r/pkg"), { path: "/r/pkg copy", isDir: true, fresh: true }, "/r")).toBe("/r");
    expect(pasteTarget(copied("/r/pkg"), { path: "/r/lib/pkg", isDir: true, fresh: true }, "/r")).toBe("/r/lib");
    // Picking that folder on purpose afterwards pastes into it.
    expect(pasteTarget(copied("/r/pkg"), { path: "/r/pkg copy", isDir: true }, "/r")).toBe("/r/pkg copy");
  });

  it("leaves a folder pasted below itself to the backend to refuse", () => {
    expect(pasteTarget(copied("/r/lib"), dir("/r/lib/deep"), "/r")).toBe("/r/lib/deep");
  });
});
