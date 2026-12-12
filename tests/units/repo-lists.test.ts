import { beforeEach, describe, expect, it, vi } from "vitest";

const gitBranches = vi.fn();
const githubPulls = vi.fn();
const githubIssues = vi.fn();
vi.mock("@/entities/repo/api/lists", () => ({
  gitBranches: (...a: unknown[]) => gitBranches(...a),
  githubPulls: (...a: unknown[]) => githubPulls(...a),
  githubIssues: (...a: unknown[]) => githubIssues(...a),
}));

import { STALE_MS, forgetLists, loadList, useLists } from "@/entities/repo/model/lists";

const root = "/r";
const slot = (kind: "branches" | "pulls" | "issues") => useLists.getState().byRoot[root]?.[kind];
const ready = (n: number) => ({ state: "ready", items: Array.from({ length: n }, (_, i) => ({ number: i })) });

beforeEach(() => {
  gitBranches.mockReset();
  githubPulls.mockReset();
  githubIssues.mockReset();
  useLists.setState({ byRoot: {} });
  vi.useRealTimers();
});

describe("loadList", () => {
  it("keeps what the backend answers, for each list on its own", async () => {
    githubPulls.mockResolvedValue(ready(2));
    gitBranches.mockResolvedValue([{ name: "main" }]);
    await loadList(root, "pulls");
    await loadList(root, "branches");
    expect(slot("pulls")?.data).toEqual(ready(2));
    expect(slot("branches")?.data).toEqual([{ name: "main" }]);
    expect(slot("issues")?.data).toBeUndefined();
    expect(slot("pulls")).toMatchObject({ loading: false, error: undefined });
  });

  it("does not ask again while a list is loading", async () => {
    let finish: (v: unknown) => void = () => {};
    githubIssues.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const first = loadList(root, "issues");
    await loadList(root, "issues");
    expect(githubIssues).toHaveBeenCalledTimes(1);
    expect(slot("issues")?.loading).toBe(true);
    finish(ready(1));
    await first;
    expect(slot("issues")?.loading).toBe(false);
  });

  it("leaves a fresh list alone unless forced, and loads a stale one again", async () => {
    vi.useFakeTimers();
    githubPulls.mockResolvedValue(ready(1));
    await loadList(root, "pulls");
    await loadList(root, "pulls");
    expect(githubPulls).toHaveBeenCalledTimes(1);
    await loadList(root, "pulls", true);
    expect(githubPulls).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(STALE_MS + 1);
    await loadList(root, "pulls");
    expect(githubPulls).toHaveBeenCalledTimes(3);
  });

  it("keeps the last answer when a later try fails, and says why", async () => {
    githubPulls.mockResolvedValueOnce(ready(3)).mockRejectedValueOnce({ kind: "io", message: "disk gone" });
    await loadList(root, "pulls");
    await loadList(root, "pulls", true);
    expect(slot("pulls")?.data).toEqual(ready(3));
    expect(slot("pulls")).toMatchObject({ error: "disk gone", loading: false });
  });

  it("clears the old error as soon as a new try starts", async () => {
    githubIssues.mockRejectedValueOnce(new Error("boom"));
    await loadList(root, "issues");
    let finish: (v: unknown) => void = () => {};
    githubIssues.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const retry = loadList(root, "issues");
    expect(slot("issues")).toMatchObject({ loading: true, error: undefined });
    finish(ready(1));
    await retry;
  });

  it("loads once more when a refresh is asked for while one is running", async () => {
    let finish: (v: unknown) => void = () => {};
    gitBranches.mockReturnValueOnce(new Promise((resolve) => (finish = resolve))).mockResolvedValueOnce([{ name: "after" }]);
    const first = loadList(root, "branches", true);
    // A checkout happened meanwhile: the answer being read is already old.
    void loadList(root, "branches", true);
    expect(gitBranches).toHaveBeenCalledTimes(1);
    finish([{ name: "before" }]);
    await first;
    expect(gitBranches).toHaveBeenCalledTimes(2);
    expect(slot("branches")?.data).toEqual([{ name: "after" }]);
  });

  it("does not load again for a plain call made while loading", async () => {
    let finish: (v: unknown) => void = () => {};
    githubPulls.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const first = loadList(root, "pulls");
    void loadList(root, "pulls");
    finish(ready(1));
    await first;
    expect(githubPulls).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failure even though nothing was loaded", async () => {
    githubIssues.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(ready(1));
    await loadList(root, "issues");
    expect(slot("issues")?.error).toBe("boom");
    await loadList(root, "issues");
    expect(slot("issues")?.data).toEqual(ready(1));
    expect(slot("issues")?.error).toBeUndefined();
  });
});

describe("forgetLists", () => {
  it("drops an answer that arrives after the repo was closed", async () => {
    let finish: (v: unknown) => void = () => {};
    githubPulls.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const pending = loadList(root, "pulls");
    forgetLists(root);
    finish(ready(1));
    await pending;
    expect(useLists.getState().byRoot[root]).toBeUndefined();
  });

  it("drops what was loaded for a closed repo", async () => {
    githubPulls.mockResolvedValue(ready(1));
    await loadList(root, "pulls");
    forgetLists(root);
    expect(useLists.getState().byRoot[root]).toBeUndefined();
  });
});
