import { beforeEach, describe, expect, it } from "vitest";
import { panesOf, useSessions, type Session } from "@/entities/session/model/store";

const session = (id: number, repoId = "r"): Session => ({
  id,
  repoId,
  seq: id,
  kind: "shell",
  title: null,
  status: "running",
  exitCode: null,
  unread: false,
});
const s = () => useSessions.getState();
const panes = (repo = "r") => panesOf(s().activeByRepo[repo], s().splitByRepo[repo]);

beforeEach(() => {
  useSessions.setState({ sessions: [], activeByRepo: {}, splitByRepo: {}, ratioByRepo: {}, visibleIds: [] });
  [1, 2, 3].forEach((id) => s().add(session(id)));
  s().add(session(9, "other"));
  s().setActive("r", 1);
});

describe("split terminal view", () => {
  it("opens the chosen session on the right with the focus, the shown one on the left", () => {
    s().split("r", 2);
    expect(panes()).toMatchObject({ left: 1, right: 2, focused: "right", ratio: 0.5 });
    expect(s().activeByRepo.r).toBe(2);
  });

  it("refuses the session already shown, one of another repo, or nothing to split from", () => {
    s().split("r", 1);
    s().split("r", 9);
    expect(s().splitByRepo.r).toBeUndefined();
    useSessions.setState({ activeByRepo: {} });
    s().split("r", 2);
    expect(s().splitByRepo.r).toBeUndefined();
  });

  it("splits a new session with the one shown before it started", () => {
    s().add(session(4));
    // Adding made 4 the active session; the left pane is the one shown before.
    s().split("r", 4, 1);
    expect(panes()).toMatchObject({ left: 1, right: 4, focused: "right" });
  });

  it("moves the focus between panes, by side or by picking the other pane's tab", () => {
    s().split("r", 2);
    s().focusPane("r", "left");
    expect(panes()).toMatchObject({ left: 1, right: 2, focused: "left" });
    expect(s().activeByRepo.r).toBe(1);
    s().setActive("r", 2);
    expect(panes()).toMatchObject({ left: 1, right: 2, focused: "right" });
  });

  it("shows another tab in the focused pane and keeps the other pane", () => {
    s().split("r", 2);
    s().setActive("r", 3);
    expect(panes()).toMatchObject({ left: 1, right: 3, focused: "right" });
  });

  it("goes back to one pane when either pane's session ends", () => {
    s().split("r", 2);
    s().remove(1);
    expect(s().splitByRepo.r).toBeUndefined();
    expect(s().activeByRepo.r).toBe(2);
    s().split("r", 3);
    s().remove(3);
    expect(s().splitByRepo.r).toBeUndefined();
    expect(s().activeByRepo.r).toBe(2);
  });

  it("keeps the divider between 20% and 80%, and remembers it for the next split", () => {
    s().split("r", 2);
    s().setSplitRatio("r", 0.05);
    expect(panes().ratio).toBe(0.2);
    s().setSplitRatio("r", 0.7);
    s().unsplit("r");
    expect(panes()).toMatchObject({ left: 2, right: undefined });
    s().split("r", 3);
    expect(panes().ratio).toBe(0.7);
  });

  it("tracks every terminal on screen, so a visible pane is not marked unread", () => {
    s().setVisible(1, true);
    s().setVisible(2, true);
    s().setVisible(2, true);
    expect(s().visibleIds).toEqual([1, 2]);
    s().remove(1);
    expect(s().visibleIds).toEqual([2]);
    s().setVisible(2, false);
    expect(s().visibleIds).toEqual([]);
  });
});
