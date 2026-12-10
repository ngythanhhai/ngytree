import { beforeEach, describe, expect, it, vi } from "vitest";

const { spawn, kill, order, terminals } = vi.hoisted(() => ({
  spawn: vi.fn(),
  kill: vi.fn((_id: number) => Promise.resolve()),
  order: [] as string[],
  // xterm needs a DOM; the actions only need to create and dispose terminals.
  terminals: {
    createTerminal: vi.fn(),
    disposeTerminal: vi.fn(),
    getTerminal: vi.fn(),
    writeOutput: vi.fn(),
    forgetEnded: vi.fn((_id: number) => false),
  },
}));

vi.mock("@/entities/session/api/pty", () => ({
  sessionSpawn: (...args: unknown[]) => {
    order.push("spawn");
    return spawn(...args);
  },
  sessionKill: (id: number) => kill(id),
  sessionWrite: vi.fn(),
  sessionResize: vi.fn(),
  onSessionOutput: vi.fn(() => {
    order.push("listen-output");
    return Promise.resolve(() => {});
  }),
  onSessionExit: vi.fn(() => {
    order.push("listen-exit");
    return Promise.resolve(() => {});
  }),
}));
vi.mock("@/entities/session/lib/terminals", () => terminals);

import { closeRepoSessions, startSession } from "@/entities/session/model/actions";
import { useSessions } from "@/entities/session/model/store";

beforeEach(() => {
  spawn.mockReset();
  kill.mockClear();
  order.length = 0;
  Object.values(terminals).forEach((fn) => fn.mockClear());
  useSessions.setState({ sessions: [], activeByRepo: {}, autoStarted: {}, splitByRepo: {}, ratioByRepo: {}, visibleIds: [] });
});

describe("startSession", () => {
  it("listens for session events before it spawns the shell", async () => {
    spawn.mockResolvedValue(7);
    await startSession("/a", "/a");
    // Events are registered once for the app; either way they come before the spawn.
    expect(order.indexOf("spawn")).toBeGreaterThan(order.indexOf("listen-output"));
    expect(useSessions.getState().sessions.map((s) => s.id)).toEqual([7]);
  });

  it("names sessions per repo", async () => {
    spawn.mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValueOnce(3);
    await startSession("/a", "/a");
    await startSession("/a", "/a");
    await startSession("/b", "/b");
    expect(useSessions.getState().sessions.map((s) => [s.repoId, s.seq])).toEqual([
      ["/a", 1],
      ["/a", 2],
      ["/b", 1],
    ]);
  });

  it("kills a shell that finished starting after its repo was closed", async () => {
    let finishSpawn: (id: number) => void = () => {};
    spawn.mockImplementation(() => new Promise<number>((resolve) => (finishSpawn = resolve)));
    const pending = startSession("/a", "/a");
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled());

    closeRepoSessions("/a");
    finishSpawn(9);
    expect(await pending).toBeNull();

    expect(kill).toHaveBeenCalledWith(9);
    expect(useSessions.getState().sessions).toEqual([]);
  });

  it("starts normally for a repo reopened after it was closed", async () => {
    closeRepoSessions("/a");
    spawn.mockResolvedValue(4);
    expect(await startSession("/a", "/a")).toBe(4);
  });
});

describe("closeRepoSessions", () => {
  it("ends the repo's sessions only, and lets the repo auto-start again", () => {
    const s = useSessions.getState();
    const base = { title: null, status: "running" as const, exitCode: null, unread: false };
    s.add({ id: 1, repoId: "/a", seq: 1, ...base });
    s.add({ id: 2, repoId: "/b", seq: 1, ...base });
    s.markAutoStarted("/a");
    closeRepoSessions("/a");
    expect(kill).toHaveBeenCalledWith(1);
    expect(kill).not.toHaveBeenCalledWith(2);
    expect(useSessions.getState().sessions.map((x) => x.id)).toEqual([2]);
    expect(useSessions.getState().autoStarted["/a"]).toBeUndefined();
  });
});
