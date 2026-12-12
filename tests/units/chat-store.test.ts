import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { read, readAgent, agents, missing, logs } = vi.hoisted(() => ({
  missing: vi.fn(),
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
  pathsMissing: (...args: unknown[]) => missing(...args),
}));
vi.mock("@/shared/api/invoke", async (orig) => ({
  ...(await orig<typeof import("@/shared/api/invoke")>()),
  call: (command: string, args: { message?: string }) => {
    if (command === "log_write") logs.push(args.message ?? "");
    return Promise.resolve();
  },
}));

import { applyLinks, refreshAgents, refreshGone, refreshTranscript, transcriptKey, useChats } from "@/entities/chat/model/store";

const chat = { provider: "claude" as const, id: "abc", cwd: "/work" };
const entry = { id: "u1", kind: "user" as const, text: "hi" };

beforeEach(() => {
  read.mockReset();
  readAgent.mockReset();
  agents.mockReset();
  missing.mockReset();
  logs.length = 0;
  useChats.setState({ links: {}, tasks: {}, finished: {}, gone: {}, transcripts: {}, agents: {} });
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

describe("finished commands", () => {
  const task = { pid: 7, command: "/usr/bin/python3 /w/s.py", elapsedSecs: 10 };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a command that ended, with how long it ran", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    // Seen at the last poll, gone at this one: it ended halfway between.
    expect(useChats.getState().finished[1]).toEqual([
      { pid: 7, command: task.command, startedAt: 990_000, endedAt: 1_001_500 },
    ]);
    expect(useChats.getState().tasks).toEqual({});
  });

  it("does not keep a short command, and keeps at most five, newest first", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [{ pid: 99, command: "git status", elapsedSecs: 1 }] }]);
    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    expect(useChats.getState().finished).toEqual({});

    for (let pid = 1; pid <= 7; pid++) {
      applyLinks([{ session: 1, chat, tasks: [{ pid, command: `job ${pid}`, elapsedSecs: 30 }] }]);
      vi.advanceTimersByTime(3000);
      applyLinks([{ session: 1, chat, tasks: [] }]);
      vi.advanceTimersByTime(3000);
    }
    expect(useChats.getState().finished[1]?.map((t) => t.pid)).toEqual([7, 6, 5, 4, 3]);
  });

  it("counts it only up to when it was last seen when nothing watched for a while", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task, { pid: 9, command: "git status", elapsedSecs: 1 }] }]);
    vi.setSystemTime(1_600_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    // Not 10 minutes later, and the one that ran a second is not kept as a long one.
    expect(useChats.getState().finished[1]).toEqual([
      { pid: 7, command: task.command, startedAt: 990_000, endedAt: 1_000_000 },
    ]);
  });

  it("does not carry a chat's commands over to another chat in the same session", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    expect(useChats.getState().finished[1]).toHaveLength(1);
    applyLinks([{ session: 1, chat: { ...chat, id: "other" }, tasks: [] }]);
    expect(useChats.getState().finished).toEqual({});
  });

  it("forgets a session's commands with its chat", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    expect(useChats.getState().finished[1]).toHaveLength(1);
    applyLinks([]);
    expect(useChats.getState().finished).toEqual({});
  });

  it("keeps the same object when a poll changes nothing", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    vi.setSystemTime(1_003_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    const first = useChats.getState().finished;
    vi.setSystemTime(1_006_000);
    applyLinks([{ session: 1, chat, tasks: [] }]);
    expect(useChats.getState().finished).toBe(first);
  });
});

describe("refreshGone", () => {
  const task = { pid: 7, command: "/usr/bin/python3 /w/s.py", elapsedSecs: 10 };

  it("marks the scripts that no longer exist, and only asks about commands that name one", async () => {
    applyLinks([
      {
        session: 1,
        chat,
        tasks: [task, { pid: 8, command: "sleep 5", elapsedSecs: 1 }, { pid: 9, command: "python3 rel.py", elapsedSecs: 1 }],
      },
    ]);
    missing.mockResolvedValue(["/w/s.py"]);
    await refreshGone();
    expect(missing).toHaveBeenCalledWith(["/w/s.py"]);
    expect(useChats.getState().gone).toEqual({ "/w/s.py": true });

    // The script is back: the mark goes.
    missing.mockResolvedValue([]);
    await refreshGone();
    expect(useChats.getState().gone).toEqual({});
  });

  it("ignores an answer that arrives after a newer one", async () => {
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    let late: (paths: string[]) => void = () => {};
    missing.mockReturnValueOnce(new Promise<string[]>((resolve) => (late = resolve)));
    const first = refreshGone();
    missing.mockResolvedValueOnce([]);
    await refreshGone();
    late(["/w/s.py"]);
    await first;
    expect(useChats.getState().gone).toEqual({});
  });

  it("asks nothing when no command names a script", async () => {
    applyLinks([{ session: 1, chat, tasks: [{ pid: 8, command: "sleep 5", elapsedSecs: 1 }] }]);
    await refreshGone();
    expect(missing).not.toHaveBeenCalled();
  });

  it("keeps what it knew when the check fails, and logs it", async () => {
    applyLinks([{ session: 1, chat, tasks: [task] }]);
    missing.mockResolvedValueOnce(["/w/s.py"]);
    await refreshGone();
    missing.mockRejectedValueOnce(new Error("boom"));
    await refreshGone();
    expect(useChats.getState().gone).toEqual({ "/w/s.py": true });
    expect(logs.some((l) => l.includes("Could not check whether scripts still exist"))).toBe(true);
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
