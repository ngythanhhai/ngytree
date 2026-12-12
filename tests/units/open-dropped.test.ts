import { beforeEach, describe, expect, it, vi } from "vitest";

const filesAmong = vi.fn();
vi.mock("@/entities/file/api/files", () => ({
  filesAmong: (...a: unknown[]) => filesAmong(...a),
  listEncodings: vi.fn(),
  listDir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  fileStamp: vi.fn(),
  createEntry: vi.fn(),
  renameEntry: vi.fn(),
  moveEntry: vi.fn(),
  deleteEntry: vi.fn(),
  readHeadFile: vi.fn(),
}));
let repos: Array<{ id: string; path: string }> = [];
vi.mock("@/entities/repo", () => ({ useRepos: { getState: () => ({ repos }) } }));

import { useSelection } from "@/entities/file/model/selection";
import { MAX_DROPPED_TABS, openDropped } from "@/pages/workspace/model/open-dropped";

const repo = { id: "/r", path: "/r", name: "r", hue: 0 };
const state = () => useSelection.getState().byRoot["/r"];

beforeEach(() => {
  filesAmong.mockReset();
  repos = [{ id: "/r", path: "/r" }];
  useSelection.setState({ byRoot: {} });
});

describe("openDropped", () => {
  it("adds the dropped files as tabs in the background, leaving the file on screen alone", async () => {
    useSelection.getState().open("/r", "/r/a.ts");
    const seq = state()?.seq;
    filesAmong.mockResolvedValue(["/out/x.txt", "/out/y.txt"]);
    await openDropped(repo, ["/out/x.txt", "/out/folder", "/out/y.txt"], false);
    expect(filesAmong).toHaveBeenCalledWith(["/out/x.txt", "/out/folder", "/out/y.txt"]);
    expect(state()?.open).toEqual(["/r/a.ts", "/out/x.txt", "/out/y.txt"]);
    expect(state()?.path).toBe("/r/a.ts");
    expect(state()?.seq).toBe(seq);
  });

  it("brings the last dropped file forward when asked to show", async () => {
    filesAmong.mockResolvedValue(["/out/x.txt", "/out/y.txt"]);
    await openDropped(repo, ["/out/x.txt", "/out/y.txt"], true);
    expect(state()?.open).toEqual(["/out/x.txt", "/out/y.txt"]);
    expect(state()?.path).toBe("/out/y.txt");
    expect(state()?.seq).toBeGreaterThan(0);
  });

  it("opens only the first few of a large drop", async () => {
    const many = Array.from({ length: MAX_DROPPED_TABS + 5 }, (_, i) => `/out/f${i}.txt`);
    filesAmong.mockResolvedValue(many);
    await openDropped(repo, many, false);
    expect(state()?.open).toEqual(many.slice(0, MAX_DROPPED_TABS));
  });

  it("opens nothing when the drop holds no files, or the check fails", async () => {
    filesAmong.mockResolvedValueOnce([]);
    await openDropped(repo, ["/out/folder"], true);
    filesAmong.mockRejectedValueOnce(new Error("boom"));
    await openDropped(repo, ["/out/x.txt"], true);
    expect(state()).toBeUndefined();
  });

  it("does not bring tabs back to a repo that was closed meanwhile", async () => {
    filesAmong.mockImplementation(async () => {
      repos = [];
      return ["/out/x.txt"];
    });
    await openDropped(repo, ["/out/x.txt"], true);
    expect(state()).toBeUndefined();
  });
});
