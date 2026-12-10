import { describe, expect, it, vi } from "vitest";

const { listenOutput } = vi.hoisted(() => ({ listenOutput: vi.fn() }));

vi.mock("@/entities/session/api/pty", () => ({
  sessionSpawn: vi.fn(),
  sessionKill: vi.fn(),
  sessionWrite: vi.fn(),
  sessionResize: vi.fn(),
  onSessionOutput: () => listenOutput(),
  onSessionExit: () => Promise.resolve(() => {}),
}));
vi.mock("@/entities/session/lib/terminals", () => ({
  createTerminal: vi.fn(),
  disposeTerminal: vi.fn(),
  getTerminal: vi.fn(),
  writeOutput: vi.fn(),
  forgetEnded: vi.fn(() => false),
}));

import { initSessionEvents } from "@/entities/session/model/actions";

describe("initSessionEvents", () => {
  it("tries again after a failed setup instead of failing until restart", async () => {
    listenOutput.mockRejectedValueOnce(new Error("no IPC yet"));
    await expect(initSessionEvents()).rejects.toThrow("no IPC yet");
    listenOutput.mockResolvedValueOnce(() => {});
    await expect(initSessionEvents()).resolves.toBeDefined();
    expect(listenOutput).toHaveBeenCalledTimes(2);
    // Once it worked, it is kept.
    await initSessionEvents();
    expect(listenOutput).toHaveBeenCalledTimes(2);
  });
});
