import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let useRepos: typeof import("@/entities/repo/model/repos").useRepos;
let RECENT_LIMIT: number;

beforeAll(async () => {
  // The store persists to localStorage, which node does not have.
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  ({ useRepos, RECENT_LIMIT } = await import("@/entities/repo/model/repos"));
});

beforeEach(() => useRepos.setState({ repos: [], activeId: null, recent: [] }));

describe("repos store", () => {
  it("adds a folder, names it after the last segment, and selects it", () => {
    useRepos.getState().add("/work/demo/");
    const { repos, activeId } = useRepos.getState();
    expect(repos).toHaveLength(1);
    expect(repos[0]).toMatchObject({ id: "/work/demo", name: "demo" });
    expect(activeId).toBe("/work/demo");
  });

  it("selects an already open folder instead of adding it twice", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.add("/b");
    s.add("/a");
    expect(useRepos.getState().repos).toHaveLength(2);
    expect(useRepos.getState().activeId).toBe("/a");
  });

  it("gives the same folder the same color every time", () => {
    useRepos.getState().add("/a");
    const first = useRepos.getState().repos[0].hue;
    useRepos.setState({ repos: [], activeId: null });
    useRepos.getState().add("/a");
    expect(useRepos.getState().repos[0].hue).toBe(first);
  });

  it("selects a neighbour when the active repo is closed", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.add("/b");
    s.add("/c");
    s.setActive("/b");
    s.remove("/b");
    expect(useRepos.getState().activeId).toBe("/c");
    useRepos.getState().remove("/c");
    expect(useRepos.getState().activeId).toBe("/a");
    useRepos.getState().remove("/a");
    expect(useRepos.getState().activeId).toBeNull();
  });

  it("remembers opened folders, newest first, without repeats", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.add("/b");
    s.add("/a");
    expect(useRepos.getState().recent).toEqual(["/a", "/b"]);
  });

  it("keeps a closed folder in the recent list and lets it be forgotten", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.remove("/a");
    expect(useRepos.getState().recent).toEqual(["/a"]);
    useRepos.getState().forget("/a");
    expect(useRepos.getState().recent).toEqual([]);
  });

  it("does not list a folder that was never open when it is closed", () => {
    useRepos.getState().remove("/never-opened");
    expect(useRepos.getState().recent).toEqual([]);
  });

  it("lists a folder open before the list existed once it is closed", () => {
    // A repo restored from storage written by an older version is open but not in `recent`.
    useRepos.setState({ repos: [{ id: "/old", path: "/old", name: "old", hue: 0 }], activeId: "/old", recent: [] });
    useRepos.getState().remove("/old");
    expect(useRepos.getState().recent).toEqual(["/old"]);
  });

  it("keeps only the latest few recent folders", () => {
    for (let i = 0; i < RECENT_LIMIT + 3; i++) useRepos.getState().add(`/r${i}`);
    const { recent } = useRepos.getState();
    expect(recent).toHaveLength(RECENT_LIMIT);
    expect(recent[0]).toBe(`/r${RECENT_LIMIT + 2}`);
  });

  it("keeps the active repo when another one is closed", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.add("/b");
    s.remove("/a");
    expect(useRepos.getState().activeId).toBe("/b");
  });
});
