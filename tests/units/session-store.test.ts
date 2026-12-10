import { beforeEach, describe, expect, it } from "vitest";
import { useSessions, type Session } from "@/entities/session/model/store";

const session = (id: number, repoId: string, extra: Partial<Session> = {}): Session => ({
  id,
  repoId,
  seq: id,
  title: null,
  status: "running",
  exitCode: null,
  unread: false,
  ...extra,
});

beforeEach(() => useSessions.setState({ sessions: [], activeByRepo: {}, autoStarted: {}, splitByRepo: {}, ratioByRepo: {}, visibleIds: [] }));

describe("session store", () => {
  it("makes a new session the repo's active one", () => {
    useSessions.getState().add(session(1, "a"));
    useSessions.getState().add(session(2, "a"));
    expect(useSessions.getState().activeByRepo.a).toBe(2);
  });

  it("falls back to the neighbour when the active session is removed", () => {
    const s = useSessions.getState();
    s.add(session(1, "a"));
    s.add(session(2, "a"));
    s.add(session(3, "a"));
    s.setActive("a", 2);
    s.remove(2);
    expect(useSessions.getState().activeByRepo.a).toBe(3);
    useSessions.getState().remove(3);
    expect(useSessions.getState().activeByRepo.a).toBe(1);
    useSessions.getState().remove(1);
    expect(useSessions.getState().activeByRepo.a).toBeUndefined();
  });

  it("does not touch another repo's active session", () => {
    const s = useSessions.getState();
    s.add(session(1, "a"));
    s.add(session(2, "b"));
    s.remove(1);
    expect(useSessions.getState().activeByRepo.b).toBe(2);
  });

  it("clears the unread mark when a session is picked", () => {
    const s = useSessions.getState();
    s.add(session(1, "a", { unread: true }));
    s.setActive("a", 1);
    expect(useSessions.getState().sessions[0].unread).toBe(false);
  });

  it("forgets that a repo was auto-started", () => {
    const s = useSessions.getState();
    s.markAutoStarted("a");
    s.clearAutoStarted("a");
    expect(useSessions.getState().autoStarted.a).toBeUndefined();
  });
});
