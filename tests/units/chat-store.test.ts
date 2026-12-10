import { beforeEach, describe, expect, it, vi } from "vitest";

const { read, logs } = vi.hoisted(() => ({ read: vi.fn(), logs: [] as string[] }));

vi.mock("@/entities/chat/api/chat", () => ({
  chatRead: (...args: unknown[]) => read(...args),
  chatLinks: vi.fn(),
  chatList: vi.fn(),
}));
vi.mock("@/shared/api/invoke", async (orig) => ({
  ...(await orig<typeof import("@/shared/api/invoke")>()),
  call: (command: string, args: { message?: string }) => {
    if (command === "log_write") logs.push(args.message ?? "");
    return Promise.resolve();
  },
}));

import { applyLinks, refreshTranscript, useChats } from "@/entities/chat/model/store";

const chat = { provider: "claude" as const, id: "abc", cwd: "/work" };
const entry = { id: "u1", kind: "user" as const, text: "hi" };

beforeEach(() => {
  read.mockReset();
  logs.length = 0;
  useChats.setState({ links: {}, transcripts: {} });
});

describe("refreshTranscript", () => {
  it("loads, then only re-reads when the size changed", async () => {
    read.mockResolvedValueOnce({ size: 10, title: "T", entries: [entry] });
    await refreshTranscript(chat);
    expect(useChats.getState().transcripts["claude:abc"]).toEqual({ status: "ready", size: 10, title: "T", entries: [entry] });

    read.mockResolvedValueOnce(null);
    await refreshTranscript(chat);
    expect(read).toHaveBeenLastCalledWith("/work", "abc", 10);
    expect(useChats.getState().transcripts["claude:abc"]).toMatchObject({ size: 10 });
  });

  it("shows an empty chat while the transcript file does not exist yet", async () => {
    read.mockRejectedValueOnce({ kind: "not_found", message: "No transcript" });
    await refreshTranscript(chat);
    expect(useChats.getState().transcripts["claude:abc"]).toEqual({ status: "ready", size: null, title: "", entries: [] });
  });

  it("hides a chat it cannot read, logs why once, and stops reading it", async () => {
    read.mockRejectedValue({ kind: "unsupported", message: "line 3: not JSON" });
    await refreshTranscript(chat);
    await refreshTranscript(chat);
    expect(useChats.getState().transcripts["claude:abc"]).toEqual({ status: "hidden" });
    expect(read).toHaveBeenCalledTimes(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("line 3: not JSON");
  });
});

describe("applyLinks", () => {
  it("keeps the same object when nothing changed", () => {
    applyLinks([{ session: 1, chat }]);
    const first = useChats.getState().links;
    applyLinks([{ session: 1, chat: { ...chat } }]);
    expect(useChats.getState().links).toBe(first);
    applyLinks([]);
    expect(useChats.getState().links).toEqual({});
  });
});
