import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { read, readAgent, agents, logs } = vi.hoisted(() => ({
  read: vi.fn(),
  readAgent: vi.fn(),
  agents: vi.fn(),
  logs: [] as string[],
}));

vi.mock("@/entities/chat/api/chat", () => ({
  chatRead: (...args: unknown[]) => read(...args),
  chatReadAgent: (...args: unknown[]) => readAgent(...args),
  chatAgents: (...args: unknown[]) => agents(...args),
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

import { applyLinks, refreshAgents, refreshTranscript, transcriptKey, useChats } from "@/entities/chat/model/store";

const chat = { provider: "claude" as const, id: "abc", cwd: "/work" };
const entry = { id: "u1", kind: "user" as const, text: "hi" };

beforeEach(() => {
  read.mockReset();
  readAgent.mockReset();
  agents.mockReset();
  logs.length = 0;
  useChats.setState({ links: {}, tasks: {}, transcripts: {}, agents: {} });
});

describe("refreshTranscript", () => {
  it("loads, then only re-reads when the size changed", async () => {
    read.mockResolvedValueOnce({ size: 10, title: "T", from: 0, entries: [entry] });
    await refreshTranscript(chat);
    expect(useChats.getState().transcripts["claude:abc"]).toEqual({ status: "ready", size: 10, title: "T", entries: [entry] });

    read.mockResolvedValueOnce(null);
    await refreshTranscript(chat);
    expect(read).toHaveBeenLastCalledWith("/work", "abc", 10);
    expect(useChats.getState().transcripts["claude:abc"]).toMatchObject({ size: 10 });
  });

  it("adds the entries a longer transcript sends after the ones it has", async () => {
    const reply = { id: "a1", kind: "assistant" as const, text: "hello" };
    read.mockResolvedValueOnce({ size: 10, title: "T", from: 0, entries: [entry] });
    await refreshTranscript(chat);
    read.mockResolvedValueOnce({ size: 20, title: "T2", from: 1, entries: [reply] });
    await refreshTranscript(chat);
    expect(read).toHaveBeenLastCalledWith("/work", "abc", 10);
    expect(useChats.getState().transcripts["claude:abc"]).toEqual({
      status: "ready",
      size: 20,
      title: "T2",
      entries: [entry, reply],
    });
  });

  it("reads it all again when the added entries do not line up with what it has", async () => {
    read.mockResolvedValueOnce({ size: 10, title: "T", from: 0, entries: [entry] });
    await refreshTranscript(chat);
    read.mockResolvedValueOnce({ size: 30, title: "T", from: 5, entries: [entry] });
    read.mockResolvedValueOnce({ size: 30, title: "T", from: 0, entries: [entry, entry] });
    await refreshTranscript(chat);
    expect(read).toHaveBeenLastCalledWith("/work", "abc", null);
    expect(useChats.getState().transcripts["claude:abc"]).toMatchObject({ size: 30, entries: [entry, entry] });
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

describe("applyLinks tasks", () => {
  const task = { pid: 7, command: "/usr/bin/python3 s.py", elapsedSecs: 90 };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists a session's commands and keeps when each began across polls", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    const first = useChats.getState().tasks;
    expect(first[1]).toEqual([{ pid: 7, command: task.command, startedAt: 1_000_000 - 90_000 }]);

    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [{ ...task, elapsedSecs: 93 }] }]);
    expect(useChats.getState().tasks).toBe(first);
  });

  it("drops them when the command ends, the link has none, or the backend sends no list", () => {
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    expect(useChats.getState().tasks).toEqual({});
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    applyLinks([{ session: 1, chat }]);
    expect(useChats.getState().tasks).toEqual({});
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    applyLinks([]);
    expect(useChats.getState().tasks).toEqual({});
  });

  it("treats the same pid running another command as a new one", () => {
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    applyLinks([{ session: 1, chat, tasks: [{ ...task, command: "sleep 1", elapsedSecs: 0 }] }]);
    expect(useChats.getState().tasks[1]?.[0].command).toBe("sleep 1");
  });
});

describe("subagents", () => {
  const agent = {
    id: "a1",
    agentType: "Explore",
    description: "Find the store",
    toolUseId: "toolu_1",
    state: "running" as const,
    depth: 1,
    updatedAt: 1000,
  };

  it("keeps the same list when nothing changed, so nothing re-renders", async () => {
    agents.mockResolvedValue([agent]);
    await refreshAgents(chat);
    const before = useChats.getState().agents["claude:abc"];
    agents.mockResolvedValue([{ ...agent }]);
    await refreshAgents(chat);
    expect(useChats.getState().agents["claude:abc"]).toBe(before);
    agents.mockResolvedValue([{ ...agent, state: "done" }]);
    await refreshAgents(chat);
    expect(useChats.getState().agents["claude:abc"]?.[0].state).toBe("done");
  });

  it("reads a subagent's transcript under its own key", async () => {
    readAgent.mockResolvedValue({ size: 5, title: "Find the store", from: 0, entries: [entry] });
    await refreshTranscript(chat, "a1");
    expect(readAgent).toHaveBeenCalledWith("/work", "abc", "a1", null);
    expect(read).not.toHaveBeenCalled();
    expect(useChats.getState().transcripts[transcriptKey(chat, "a1")]).toMatchObject({ status: "ready", size: 5 });
    expect(useChats.getState().transcripts[transcriptKey(chat)]).toBeUndefined();
  });
});
