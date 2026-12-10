import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Repo } from "@/entities/repo";

const startSession = vi.fn();
vi.mock("@/entities/session", async (importActual) => ({
  ...(await importActual<typeof import("@/entities/session")>()),
  startSession: (...args: unknown[]) => startSession(...args),
}));

const { useSessions } = await import("@/entities/session");
const { toggleSplit } = await import("@/pages/workspace/model/split-terminal");

const repo = { id: "r", path: "/r", name: "r" } as Repo;
const s = () => useSessions.getState();
const shell = (id: number) => ({ id, repoId: "r", seq: id, kind: "shell" as const, title: null, status: "running" as const, exitCode: null, unread: false });

beforeEach(() => {
  startSession.mockReset();
  useSessions.setState({ sessions: [], activeByRepo: {}, splitByRepo: {}, ratioByRepo: {}, visibleIds: [] });
});

describe("toggleSplit", () => {
  it("starts one shell for a double press, and splits it with the one shown", async () => {
    s().add(shell(1));
    let finish: (id: number) => void = () => {};
    startSession.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          finish = (id) => {
            s().add(shell(id));
            resolve(id);
          };
        }),
    );
    const first = toggleSplit(repo);
    const second = toggleSplit(repo);
    finish(2);
    await Promise.all([first, second]);
    expect(startSession).toHaveBeenCalledTimes(1);
    expect(s().splitByRepo.r).toMatchObject({ other: 1, otherSide: "left" });
    expect(s().activeByRepo.r).toBe(2);
    // Again: back to one pane, with no new shell.
    await toggleSplit(repo);
    expect(s().splitByRepo.r).toBeUndefined();
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it("with no terminal yet, only starts one", async () => {
    startSession.mockImplementation(async () => {
      s().add(shell(5));
      return 5;
    });
    await toggleSplit(repo);
    expect(s().splitByRepo.r).toBeUndefined();
    expect(s().activeByRepo.r).toBe(5);
  });
});
