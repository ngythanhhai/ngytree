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
vi.mock("@/entities/file/api/files", () => ({
  readFile: (...a: unknown[]) => readFile(...a),
  readHeadFile: (...a: unknown[]) => readHeadFile(...a),
  writeFile: (...a: unknown[]) => writeFile(...a),
  listEncodings: vi.fn(),
  listDir: vi.fn(),
  createEntry: vi.fn(),
}));
vi.mock("@/entities/repo", () => ({ refreshGit: vi.fn() }));

import { useDocs } from "@/entities/file/model/documents";
import { getModel, loadDocument, loadHead, onModelRelease, saveDocument } from "@/features/editor/model/documents";

const text = (t: string, extra: Record<string, unknown> = {}) => ({
  kind: "text",
  text: t,
  encoding: "UTF-8",
  bom: false,
  detected: true,
  lossy: false,
  size: t.length,
  ...extra,
});
const meta = (path: string) => useDocs.getState().docs[path];

beforeEach(() => {
  readFile.mockReset();
  readHeadFile.mockReset();
  writeFile.mockReset();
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
    writeFile.mockResolvedValue(undefined);
    await loadDocument("/r", "/r/d.txt");
    (getModel("/r/d.txt") as unknown as { edit: (v: string) => void }).edit("two");
    expect(meta("/r/d.txt")?.dirty).toBe(true);
    expect(await saveDocument("/r/d.txt")).toBe(true);
    expect(writeFile).toHaveBeenCalledWith("/r", "/r/d.txt", "two", "UTF-8", false);
    expect(meta("/r/d.txt")?.dirty).toBe(false);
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
