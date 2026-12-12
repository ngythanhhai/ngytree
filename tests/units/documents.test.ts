import { beforeEach, describe, expect, it, vi } from "vitest";

// A model with just the parts documents.ts uses; real Monaco needs a browser.
function fakeModel(initial: string) {
  let text = initial;
  let version = 1;
  const listeners: Array<() => void> = [];
  const model = {
    disposed: false,
    getValue: () => text,
    setValue: (v: string) => {
      text = v;
      version++;
    },
    getAlternativeVersionId: () => version,
    /** Undo back to a version: Monaco gives the same alternative version id again. */
    undoTo: (v: string, to: number) => {
      text = v;
      version = to;
      listeners.forEach((l) => l());
    },
    onDidChangeContent: (l: () => void) => void listeners.push(l),
    getEOL: () => "\n",
    getLanguageId: () => "plaintext",
    dispose: () => {
      model.disposed = true;
    },
    edit: (v: string) => {
      text = v;
      version++;
      listeners.forEach((l) => l());
    },
    // Single-line positions are enough here: column = offset + 1.
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
    pushStackElement: () => {},
    edits: [] as Array<{ startColumn: number; endColumn: number; text: string }>,
    pushEditOperations: (_sel: unknown, ops: Array<{ range: { startColumn: number; endColumn: number }; text: string }>) => {
      for (const op of ops) {
        model.edits.push({ ...op.range, text: op.text });
        text = text.slice(0, op.range.startColumn - 1) + op.text + text.slice(op.range.endColumn - 1);
      }
      version++;
      listeners.forEach((l) => l());
      return null;
    },
  };
  return model;
}
vi.mock("@/features/editor/model/monaco", () => ({
  monaco: {
    editor: { createModel: (text: string) => fakeModel(text) },
    Uri: { file: (p: string) => p, from: (o: { path: string }) => o.path },
  },
}));

const readFile = vi.fn();
const readHeadFile = vi.fn();
const writeFile = vi.fn();
const fileStamp = vi.fn();
vi.mock("@/entities/file/api/files", () => ({
  readFile: (...a: unknown[]) => readFile(...a),
  readHeadFile: (...a: unknown[]) => readHeadFile(...a),
  writeFile: (...a: unknown[]) => writeFile(...a),
  fileStamp: (...a: unknown[]) => fileStamp(...a),
  listEncodings: vi.fn(),
  listDir: vi.fn(),
  createEntry: vi.fn(),
  renameEntry: vi.fn(),
  deleteEntry: vi.fn(),
}));
// The tests' root, "/r", is an open repo: saving a file in it refreshes its git status.
vi.mock("@/entities/repo", () => ({ refreshGit: vi.fn(), useRepos: { getState: () => ({ repos: [{ path: "/r" }] }) } }));

import { useDocs } from "@/entities/file/model/documents";
import {
  closeDocument,
  getModel,
  keepMine,
  loadDocument,
  loadHead,
  onModelRelease,
  refreshDocument,
  renameDocuments,
  saveDocument,
} from "@/features/editor/model/documents";

const text = (t: string, extra: Record<string, unknown> = {}) => ({
  kind: "text",
  text: t,
  encoding: "UTF-8",
  bom: false,
  detected: true,
  lossy: false,
  size: t.length,
  modified: 1000,
  ...extra,
});
const edit = (path: string, v: string) => (getModel(path) as unknown as { edit: (v: string) => void }).edit(v);
const meta = (path: string) => useDocs.getState().docs[path];

beforeEach(() => {
  readFile.mockReset();
  readHeadFile.mockReset();
  writeFile.mockReset();
  fileStamp.mockReset();
  useDocs.setState({ docs: {} });
});

describe("loadDocument", () => {
  it("opens a text file clean, and reuses its model on the next call", async () => {
    readFile.mockResolvedValue(text("hello"));
    await loadDocument("/r", "/r/a.txt");
    expect(getModel("/r/a.txt")?.getValue()).toBe("hello");
    expect(meta("/r/a.txt")).toMatchObject({ status: "ready", dirty: false, encoding: "UTF-8" });
    await loadDocument("/r", "/r/a.txt");
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it("marks the file dirty on edit and clean again after a save", async () => {
    readFile.mockResolvedValue(text("one"));
    writeFile.mockResolvedValue({ size: 3, modified: 2000 });
    await loadDocument("/r", "/r/d.txt");
    edit("/r/d.txt", "two");
    expect(meta("/r/d.txt")?.dirty).toBe(true);
    expect(await saveDocument("/r/d.txt")).toBe(true);
    // The save names the stamp the file had when it was read.
    expect(writeFile).toHaveBeenCalledWith("/r", "/r/d.txt", "two", "UTF-8", false, { size: 3, modified: 1000 });
    expect(meta("/r/d.txt")?.dirty).toBe(false);
  });

  it("reads and saves a file from outside the repo through its own folder, without touching git status", async () => {
    const { refreshGit } = await import("@/entities/repo");
    vi.mocked(refreshGit).mockClear();
    readFile.mockResolvedValue(text("log"));
    writeFile.mockResolvedValue({ size: 4, modified: 2000 });
    await loadDocument("/Users/me/Downloads", "/Users/me/Downloads/log.txt");
    expect(readFile).toHaveBeenCalledWith("/Users/me/Downloads", "/Users/me/Downloads/log.txt", undefined);
    edit("/Users/me/Downloads/log.txt", "logs");
    expect(await saveDocument("/Users/me/Downloads/log.txt")).toBe(true);
    expect(writeFile.mock.calls[0][0]).toBe("/Users/me/Downloads");
    expect(refreshGit).not.toHaveBeenCalled();
  });

  it("refreshes the status of the open repo a dropped file is in, not the one it is a tab of", async () => {
    const { refreshGit } = await import("@/entities/repo");
    vi.mocked(refreshGit).mockClear();
    readFile.mockResolvedValue(text("x"));
    writeFile.mockResolvedValue({ size: 2, modified: 2000 });
    // Read through its own folder, which lies inside the open repo "/r".
    await loadDocument("/r/src", "/r/src/n.ts");
    edit("/r/src/n.ts", "xy");
    expect(await saveDocument("/r/src/n.ts")).toBe(true);
    expect(refreshGit).toHaveBeenCalledWith("/r");
  });

  it("keeps the newest request when an older read finishes last", async () => {
    const slow = new Promise((resolve) => setTimeout(() => resolve(text("as shift-jis", { encoding: "Shift_JIS" })), 20));
    readFile.mockReturnValueOnce(slow).mockResolvedValueOnce(text("as euc-jp", { encoding: "EUC-JP" }));
    const first = loadDocument("/r", "/r/e.txt", { encoding: "Shift_JIS" });
    const second = loadDocument("/r", "/r/e.txt", { encoding: "EUC-JP" });
    await Promise.all([first, second]);
    expect(getModel("/r/e.txt")?.getValue()).toBe("as euc-jp");
    expect(meta("/r/e.txt")?.encoding).toBe("EUC-JP");
  });

  it("clears the read-only mark when a later read is not text", async () => {
    readFile.mockResolvedValueOnce(text("bad", { lossy: true }));
    await loadDocument("/r", "/r/f.bin");
    expect(meta("/r/f.bin")?.lossy).toBe(true);
    readFile.mockResolvedValueOnce({ kind: "binary", size: 10 });
    await loadDocument("/r", "/r/f.bin", { force: true });
    expect(meta("/r/f.bin")).toMatchObject({ status: "binary", lossy: false });
    expect(getModel("/r/f.bin")).toBeUndefined();
  });

  it("reports a read error and clears an old lossy mark", async () => {
    readFile.mockResolvedValueOnce(text("bad", { lossy: true }));
    await loadDocument("/r", "/r/g.txt");
    readFile.mockRejectedValueOnce({ kind: "not_found", message: "gone" });
    await loadDocument("/r", "/r/g.txt", { force: true });
    expect(meta("/r/g.txt")).toMatchObject({ status: "error", error: "gone", lossy: false });
  });

  it("refuses to save text that was read with invalid bytes", async () => {
    readFile.mockResolvedValue(text("bad", { lossy: true }));
    await loadDocument("/r", "/r/h.txt");
    expect(await saveDocument("/r/h.txt")).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("models and editors", () => {
  it("takes a model out of every editor before disposing it", async () => {
    readFile.mockResolvedValueOnce(text("x"));
    await loadDocument("/r", "/r/i.txt");
    const model = getModel("/r/i.txt") as unknown as { disposed: boolean };
    const seen: boolean[] = [];
    const off = onModelRelease((released) => seen.push((released as unknown as { disposed: boolean }).disposed));
    readFile.mockResolvedValueOnce({ kind: "too_large", size: 99, limit: 10 });
    await loadDocument("/r", "/r/i.txt", { force: true });
    off();
    expect(seen).toEqual([false]);
    expect(model.disposed).toBe(true);
  });

  it("releases the committed copy before disposing it when HEAD has no text", async () => {
    readFile.mockResolvedValue(text("w"));
    await loadDocument("/r", "/r/j.txt");
    readHeadFile.mockResolvedValueOnce(text("old"));
    const head = (await loadHead("/r", "/r/j.txt")) as unknown as { disposed: boolean };
    const seen: boolean[] = [];
    const off = onModelRelease((m) => seen.push((m as unknown as { disposed: boolean }).disposed));
    readHeadFile.mockResolvedValueOnce(null);
    expect(await loadHead("/r", "/r/j.txt")).toBeNull();
    off();
    expect(seen).toEqual([false]);
    expect(head.disposed).toBe(true);
  });
});

describe("changes made on disk", () => {
  it("does not re-read a file whose stamp did not change", async () => {
    readFile.mockResolvedValue(text("same"));
    await loadDocument("/r", "/r/k.txt");
    fileStamp.mockResolvedValue({ size: 4, modified: 1000 });
    await refreshDocument("/r/k.txt");
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it("re-reads a clean file that changed on disk", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/l.txt");
    fileStamp.mockResolvedValue({ size: 9, modified: 5000 });
    readFile.mockResolvedValueOnce(text("agent did", { modified: 5000 }));
    await refreshDocument("/r/l.txt");
    expect(getModel("/r/l.txt")?.getValue()).toBe("agent did");
    expect(meta("/r/l.txt")).toMatchObject({ dirty: false, changedOnDisk: false });
  });

  it("shows a clean file that became binary as binary, and stops re-reading it", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/bin.txt");
    fileStamp.mockResolvedValue({ size: 900, modified: 5000 });
    readFile.mockResolvedValue({ kind: "binary", size: 900, modified: 5000 });
    await refreshDocument("/r/bin.txt");
    await vi.waitFor(() => expect(meta("/r/bin.txt")?.status).toBe("binary"));
    expect(getModel("/r/bin.txt")).toBeUndefined();
    const reads = readFile.mock.calls.length;
    await refreshDocument("/r/bin.txt");
    expect(readFile).toHaveBeenCalledTimes(reads);
  });

  it("keeps edits made while the read of a binary replacement was in flight", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/bin2.txt");
    fileStamp.mockResolvedValue({ size: 900, modified: 5000 });
    readFile.mockImplementationOnce(async () => {
      edit("/r/bin2.txt", "mine");
      return { kind: "binary", size: 900, modified: 5000 };
    });
    await refreshDocument("/r/bin2.txt");
    expect(getModel("/r/bin2.txt")?.getValue()).toBe("mine");
    expect(meta("/r/bin2.txt")).toMatchObject({ dirty: true, changedOnDisk: true });
  });

  it("keeps unsaved edits and flags the file when it changed on disk", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/m.txt");
    edit("/r/m.txt", "mine");
    fileStamp.mockResolvedValue({ size: 9, modified: 5000 });
    await refreshDocument("/r/m.txt");
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(getModel("/r/m.txt")?.getValue()).toBe("mine");
    expect(meta("/r/m.txt")).toMatchObject({ dirty: true, changedOnDisk: true });
  });

  it("flags a save that would overwrite a change on disk, and overwrites once the user keeps theirs", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/n.txt");
    edit("/r/n.txt", "mine");
    writeFile.mockRejectedValueOnce({ kind: "conflict", message: "changed on disk" });
    expect(await saveDocument("/r/n.txt")).toBe(false);
    expect(meta("/r/n.txt")).toMatchObject({ dirty: true, changedOnDisk: true });

    fileStamp.mockResolvedValue({ size: 9, modified: 5000 });
    await keepMine("/r/n.txt");
    expect(meta("/r/n.txt")?.changedOnDisk).toBe(false);
    writeFile.mockResolvedValueOnce({ size: 4, modified: 6000 });
    expect(await saveDocument("/r/n.txt")).toBe(true);
    expect(writeFile).toHaveBeenLastCalledWith("/r", "/r/n.txt", "mine", "UTF-8", false, { size: 9, modified: 5000 });
    expect(meta("/r/n.txt")?.dirty).toBe(false);
  });

  it("does not let a refresh undo a reopen with another encoding", async () => {
    readFile.mockResolvedValueOnce(text("x"));
    await loadDocument("/r", "/r/o.txt");
    let finishReopen: (v: unknown) => void = () => {};
    readFile.mockImplementationOnce(() => new Promise((resolve) => (finishReopen = resolve)));
    const reopen = loadDocument("/r", "/r/o.txt", { encoding: "Shift_JIS" });
    fileStamp.mockResolvedValue({ size: 9, modified: 5000 });
    await refreshDocument("/r/o.txt");
    finishReopen(text("as sjis", { encoding: "Shift_JIS" }));
    await reopen;
    expect(fileStamp).not.toHaveBeenCalled();
    expect(meta("/r/o.txt")?.encoding).toBe("Shift_JIS");
  });

  it("runs saves of one file one after another", async () => {
    readFile.mockResolvedValueOnce(text("a"));
    await loadDocument("/r", "/r/p.txt");
    edit("/r/p.txt", "b");
    const calls: string[] = [];
    writeFile.mockImplementation(async (_r, _p, t: string) => {
      calls.push(`start ${t}`);
      await new Promise((r) => setTimeout(r, 5));
      calls.push(`end ${t}`);
      return { size: 1, modified: 2000 + calls.length };
    });
    const first = saveDocument("/r/p.txt");
    edit("/r/p.txt", "c");
    const second = saveDocument("/r/p.txt");
    await Promise.all([first, second]);
    // The second write starts only after the first one ended.
    expect(calls.map((c) => c.split(" ")[0])).toEqual(["start", "end", "start", "end"]);
  });
});

describe("closing", () => {
  it("keeps no committed copy for a file closed while it loaded", async () => {
    readFile.mockResolvedValueOnce(text("w"));
    await loadDocument("/r", "/r/q.txt");
    let finish: (v: unknown) => void = () => {};
    readHeadFile.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const head = loadHead("/r", "/r/q.txt");
    closeDocument("/r/q.txt");
    finish(text("old"));
    expect(await head).toBeNull();
  });
});

describe("picking up disk changes in place", () => {
  it("edits only the changed part, so the cursor and undo history stay", async () => {
    readFile.mockResolvedValueOnce(text("hello world"));
    await loadDocument("/r", "/r/s.txt");
    fileStamp.mockResolvedValue({ size: 11, modified: 5000 });
    readFile.mockResolvedValueOnce(text("hello there", { modified: 5000 }));
    await refreshDocument("/r/s.txt");
    const model = getModel("/r/s.txt") as unknown as { getValue: () => string; edits: unknown[] };
    expect(model.getValue()).toBe("hello there");
    expect(model.edits).toEqual([{ startLineNumber: 1, startColumn: 7, endLineNumber: 1, endColumn: 12, text: "there" }]);
    expect(meta("/r/s.txt")?.dirty).toBe(false);
  });

  it("clears the changed-on-disk bar once the disk copy matches the editor again", async () => {
    readFile.mockResolvedValueOnce(text("same"));
    await loadDocument("/r", "/r/t.txt");
    const model = getModel("/r/t.txt") as unknown as {
      getAlternativeVersionId: () => number;
      undoTo: (v: string, to: number) => void;
    };
    const saved = model.getAlternativeVersionId();
    edit("/r/t.txt", "mine");
    // A formatter rewrites the file with the same bytes: new stamp, same text.
    fileStamp.mockResolvedValue({ size: 4, modified: 5000 });
    await refreshDocument("/r/t.txt");
    expect(meta("/r/t.txt")?.changedOnDisk).toBe(true);
    // The user undoes back to the text on disk; nothing is left to decide.
    model.undoTo("same", saved);
    fileStamp.mockResolvedValue({ size: 4, modified: 6000 });
    readFile.mockResolvedValueOnce(text("same", { modified: 6000 }));
    await refreshDocument("/r/t.txt");
    expect(meta("/r/t.txt")).toMatchObject({ dirty: false, changedOnDisk: false });
  });
});

describe("renameDocuments", () => {
  it("moves an open file to its new path with its unsaved edits", async () => {
    readFile.mockResolvedValueOnce(text("old"));
    await loadDocument("/r", "/r/rn/old.txt");
    edit("/r/rn/old.txt", "mine");
    const before = getModel("/r/rn/old.txt") as unknown as { disposed: boolean };
    renameDocuments("/r/rn/old.txt", "/r/rn/new.txt");
    expect(getModel("/r/rn/old.txt")).toBeUndefined();
    expect(meta("/r/rn/old.txt")).toBeUndefined();
    expect(before.disposed).toBe(true);
    expect(getModel("/r/rn/new.txt")?.getValue()).toBe("mine");
    expect(meta("/r/rn/new.txt")).toMatchObject({ root: "/r", status: "ready", dirty: true, encoding: "UTF-8" });
    // Already open under the new path: no read from disk.
    await loadDocument("/r", "/r/rn/new.txt");
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it("moves every open file inside a renamed folder, and keeps clean ones clean", async () => {
    readFile.mockResolvedValueOnce(text("a")).mockResolvedValueOnce(text("b")).mockResolvedValueOnce(text("c"));
    await loadDocument("/r", "/r/src/a.ts");
    await loadDocument("/r", "/r/src/deep/b.ts");
    await loadDocument("/r", "/r/srcx/c.ts");
    renameDocuments("/r/src", "/r/lib");
    expect(getModel("/r/lib/a.ts")?.getValue()).toBe("a");
    expect(getModel("/r/lib/deep/b.ts")?.getValue()).toBe("b");
    expect(meta("/r/lib/a.ts")?.dirty).toBe(false);
    // A sibling whose name only starts the same is not inside the folder.
    expect(getModel("/r/srcx/c.ts")?.getValue()).toBe("c");
  });

  it("keeps the file and its edits when the new path is the same", async () => {
    readFile.mockResolvedValueOnce(text("same"));
    await loadDocument("/r", "/r/rn/same.txt");
    edit("/r/rn/same.txt", "kept");
    renameDocuments("/r/rn/same.txt", "/r/rn/same.txt");
    expect(getModel("/r/rn/same.txt")?.getValue()).toBe("kept");
    expect(meta("/r/rn/same.txt")?.dirty).toBe(true);
  });

  it("drops a read of the old path still in flight", async () => {
    let finish: (v: unknown) => void = () => {};
    readFile.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const loading = loadDocument("/r", "/r/slow.txt");
    renameDocuments("/r/slow.txt", "/r/fast.txt");
    finish(text("late"));
    await loading;
    expect(getModel("/r/slow.txt")).toBeUndefined();
    expect(meta("/r/slow.txt")).toBeUndefined();
  });
});
