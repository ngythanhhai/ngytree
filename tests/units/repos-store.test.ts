import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let useRepos: typeof import("@/entities/repo/model/repos").useRepos;

beforeAll(async () => {
  // The store persists to localStorage, which node does not have.
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  ({ useRepos } = await import("@/entities/repo/model/repos"));
});

beforeEach(() => useRepos.setState({ repos: [], activeId: null }));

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

  it("keeps the active repo when another one is closed", () => {
    const s = useRepos.getState();
    s.add("/a");
    s.add("/b");
    s.remove("/a");
    expect(useRepos.getState().activeId).toBe("/b");
  });
});
